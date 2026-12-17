test_that("a request goes to the v0 route at FPHD_API_URL", {
  withr::local_envvar(FPHD_API_URL = "https://api.example.test")
  last_request <- mock_api()

  fphd_area_types()

  expect_equal(last_request()$url, "https://api.example.test/v0/area-types")
})

test_that("a vector becomes a comma-separated list and NULL arguments are left out", {
  last_request <- mock_api()

  fphd_data(indicator = c(108, 40501), area = "E06000047", latest = 1)

  expect_equal(
    httr2::url_parse(last_request()$url)$query,
    list(indicator = "108,40501", area = "E06000047", latest = "1")
  )
})

test_that("an empty string asks for rows not broken down", {
  last_request <- mock_api()

  fphd_data(indicator = 108, sex = c("m", ""), deprivation = "")

  expect_match(last_request()$url, "sex=m,&deprivation=$")
})

test_that("a Date is sent as an ISO 8601 date", {
  last_request <- mock_api()

  fphd_data(indicator = 108, from = as.Date("2020-04-01"))

  expect_equal(httr2::url_parse(last_request()$url)$query$from, "2020-04-01")
})

test_that("a table is read from CSV into a tibble", {
  mock_api("short_id,name\n108,Under 75 mortality\n")

  indicators <- fphd_indicators(q = "mortality")

  expect_s3_class(indicators, "tbl_df")
  expect_equal(indicators$short_id, 108)
  expect_equal(indicators$name, "Under 75 mortality")
})

test_that("a table asks for CSV and a resource asks for JSON", {
  last_request <- mock_api()
  fphd_topics()
  expect_equal(last_request()$headers$Accept, "text/csv")

  last_request <- mock_api('{"code": "E06000047"}', content_type = "application/json")
  area <- fphd_area("E06000047")
  expect_equal(last_request()$headers$Accept, "application/json")
  expect_equal(last_request()$url, paste0(fphd:::default_api_url, "/v0/areas/E06000047"))
  expect_equal(area$code, "E06000047")
})

test_that("the credentials in the environment are sent with basic auth", {
  withr::local_envvar(FPHD_API_USERNAME = "analyst", FPHD_API_PASSWORD = "secret")
  last_request <- mock_api()

  fphd_area_types()

  expect_equal(
    httr2::req_get_headers(last_request(), redacted = "reveal")$Authorization,
    "Basic YW5hbHlzdDpzZWNyZXQ="
  )
})

test_that("no credentials are sent when none are set", {
  withr::local_envvar(FPHD_API_USERNAME = NA, FPHD_API_PASSWORD = NA)
  last_request <- mock_api()

  fphd_area_types()

  expect_null(last_request()$headers$Authorization)
})

test_that("an error shows the API's explanation", {
  mock_api(
    '{"error": "unknown_parameter", "detail": "Unknown parameter indicatr."}',
    status = 400,
    content_type = "application/problem+json"
  )

  expect_error(fphd_area_types(), "Unknown parameter indicatr.")
})

test_that("a 401 says which variables hold the credentials", {
  mock_api("Unauthorized", status = 401, content_type = "text/plain")

  expect_error(fphd_area_types(), "FPHD_API_USERNAME and FPHD_API_PASSWORD")
})
