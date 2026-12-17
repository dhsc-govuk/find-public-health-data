# Answers every request with `body`, and returns a function that gives the last request made.
mock_api <- function(body = "a,b\n1,x\n", status = 200, content_type = "text/csv", env = parent.frame()) {
  last <- NULL
  httr2::local_mocked_responses(function(req) {
    last <<- req
    httr2::response(
      status_code = status,
      headers = list(`Content-Type` = content_type),
      body = charToRaw(body)
    )
  }, env = env)
  function() last
}
