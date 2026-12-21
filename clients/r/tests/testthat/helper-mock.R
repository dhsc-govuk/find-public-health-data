# Clears every setting, so that no test depends on the environment it runs in.
local_no_settings <- function(env = parent.frame()) {
  withr::local_options(
    fphd.url = NULL,
    fphd.username = NULL,
    fphd.password = NULL,
    fphd.proxy = NULL,
    .local_envir = env
  )
  withr::local_envvar(
    FPHD_API_URL = NA,
    FPHD_API_USERNAME = NA,
    FPHD_API_PASSWORD = NA,
    .local_envir = env
  )
}

# Points the package at a test address and answers every request with `body`. Returns a function
# that gives the last request made.
mock_api <- function(
  body = "a,b\n1,x\n",
  status = 200,
  content_type = "text/csv",
  env = parent.frame()
) {
  local_no_settings(env)
  withr::local_options(fphd.url = "https://api.example.test", .local_envir = env)
  last <- NULL
  httr2::local_mocked_responses(
    function(req) {
      last <<- req
      httr2::response(
        status_code = status,
        headers = list(`Content-Type` = content_type),
        body = charToRaw(body)
      )
    },
    env = env
  )
  function() last
}

authorization <- function(req) {
  httr2::req_get_headers(req, redacted = "reveal")$Authorization
}
