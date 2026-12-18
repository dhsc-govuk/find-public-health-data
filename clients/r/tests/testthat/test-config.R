test_that("a request fails without the API's address", {
  local_no_settings()

  expect_error(fphd_area_types(), "fphd_config(url = )", fixed = TRUE)
})

test_that("each setting falls back to its environment variable", {
  local_no_settings()
  withr::local_envvar(
    FPHD_API_URL = "https://env.example.test",
    FPHD_API_USERNAME = "analyst",
    FPHD_API_PASSWORD = "secret"
  )
  last <- NULL
  httr2::local_mocked_responses(function(req) {
    last <<- req
    httr2::response(headers = list(`Content-Type` = "text/csv"), body = charToRaw("a\n1\n"))
  })

  fphd_area_types()

  expect_equal(last$url, "https://env.example.test/v0/area-types")
  expect_equal(authorization(last), "Basic YW5hbHlzdDpzZWNyZXQ=")
})

test_that("fphd_config() takes precedence over the environment", {
  last_request <- mock_api()
  withr::local_envvar(FPHD_API_URL = "https://env.example.test")
  fphd_config(url = "https://config.example.test")

  fphd_area_types()

  expect_equal(last_request()$url, "https://config.example.test/v0/area-types")
})

test_that("requests go through the configured proxy", {
  last_request <- mock_api()
  fphd_config(proxy = "http://proxy.example.test:8080")

  fphd_area_types()

  expect_equal(last_request()$options$proxy, "http://proxy.example.test:8080")
})

test_that("requests leave the proxy to curl when none is configured", {
  last_request <- mock_api()

  fphd_area_types()

  expect_null(last_request()$options$proxy)
})

test_that("fphd_config() changes only the settings it is given", {
  local_no_settings()
  fphd_config(url = "https://api.example.test", username = "analyst")

  previous <- fphd_config(username = "someone-else")

  expect_equal(getOption("fphd.url"), "https://api.example.test")
  expect_equal(getOption("fphd.username"), "someone-else")
  expect_equal(previous, list(fphd.username = "analyst"))
})
