# Builds a request to a v0 route. NULL arguments are left out of the query string, and
# vectors become comma-separated lists, as the API expects. An empty string is kept, because
# the API reads `sex=` as "not broken down by sex".
api_request <- function(path, query = list()) {
  query <- Filter(Negate(is.null), query)
  query <- lapply(query, function(value) if (inherits(value, "Date")) format(value) else value)

  req <- httr2::request(api_url()) |>
    httr2::req_url_path_append("v0", path) |>
    httr2::req_url_query(!!!query, .multi = "comma") |>
    httr2::req_user_agent(paste0("fphd-r/", utils::packageVersion("fphd"))) |>
    httr2::req_error(body = error_body)

  username <- setting("username")
  password <- setting("password")
  if (is.null(username) != is.null(password)) {
    stop("Give both a username and a password, or neither.", call. = FALSE)
  }
  if (!is.null(username)) {
    req <- httr2::req_auth_basic(req, username, password)
  }
  # Without a proxy here, curl uses the one in `https_proxy`, if any.
  proxy <- getOption("fphd.proxy")
  if (!is.null(proxy)) {
    req <- httr2::req_proxy(req, proxy)
  }
  req
}

# Adds the API's own explanation to an error. Errors from the API are problem details, with
# the explanation in `detail`.
error_body <- function(resp) {
  if (httr2::resp_status(resp) == 401 && is.null(setting("username"))) {
    return(paste(
      "Give the credentials you were given with fphd_config(username = , password = ),",
      "or FPHD_API_USERNAME and FPHD_API_PASSWORD."
    ))
  }
  if (httr2::resp_status(resp) == 401) {
    return("The API rejected the username and password. Check the ones you gave.")
  }
  tryCatch(httr2::resp_body_json(resp)$detail, error = function(e) NULL)
}

# Fetches a table as CSV and returns it as a tibble.
get_table <- function(path, query = list()) {
  api_request(path, query) |>
    httr2::req_headers(Accept = "text/csv") |>
    httr2::req_perform() |>
    httr2::resp_body_string() |>
    I() |>
    # A column can be empty for thousands of rows, so read every row before guessing its type.
    readr::read_csv(show_col_types = FALSE, guess_max = Inf)
}

# Fetches a resource that isn't a table, such as one indicator's metadata, as a list.
get_json <- function(path) {
  api_request(path) |>
    httr2::req_headers(Accept = "application/json") |>
    httr2::req_perform() |>
    httr2::resp_body_string() |>
    jsonlite::fromJSON()
}
