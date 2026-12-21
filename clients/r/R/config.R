#' Configure the package
#'
#' Sets the API's address, the credentials and any proxy for the rest of the R session. Call it
#' at the top of a script, before any other fphd function.
#'
#' The address or a credential not given here comes from an environment variable: `FPHD_API_URL`,
#' `FPHD_API_USERNAME` or `FPHD_API_PASSWORD`. Environment variables set in `.Renviron` keep the
#' password out of scripts you share.
#'
#' Without `proxy`, requests use the proxy in the `https_proxy` environment variable, if it is set,
#' as other R packages that use curl do.
#'
#' @param url The API's address, without `/v0`, such as
#'   `"https://api.dev.find-public-health-data.uk"`. The package has no default, so every
#'   script says which environment it uses.
#' @param username,password The credentials you were given. The API asks for them during private
#'   beta.
#' @param proxy The address of the proxy to send requests through, such as
#'   `"http://proxy.example.com:8080"`. Use it when your network only reaches the internet through
#'   a proxy and `https_proxy` isn't set.
#' @returns The previous values of the settings given, invisibly, as [options()] returns them.
#' @examples
#' \dontrun{
#' fphd_config(
#'   url = "https://api.dev.find-public-health-data.uk",
#'   username = "your-username",
#'   password = "your-password"
#' )
#' }
#' @export
fphd_config <- function(url = NULL, username = NULL, password = NULL, proxy = NULL) {
  settings <- list(
    fphd.url = url,
    fphd.username = username,
    fphd.password = password,
    fphd.proxy = proxy
  )
  invisible(options(Filter(Negate(is.null), settings)))
}

# Returns a setting from fphd_config(), or else from its environment variable, or NULL if neither
# is set.
setting <- function(name) {
  value <- getOption(paste0("fphd.", name))
  if (is.null(value)) {
    value <- Sys.getenv(paste0("FPHD_API_", toupper(name)))
  }
  if (nzchar(value)) value else NULL
}

api_url <- function() {
  url <- setting("url")
  if (is.null(url)) {
    stop(
      "Set the API's address with fphd_config(url = ) or the FPHD_API_URL environment variable.",
      call. = FALSE
    )
  }
  url
}
