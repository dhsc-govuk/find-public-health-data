test_that("a request goes to the v0 route at the configured address", {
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
  expect_equal(last_request()$url, "https://api.example.test/v0/areas/E06000047")
  expect_equal(area$code, "E06000047")
})

test_that("the configured credentials are sent with basic auth", {
  last_request <- mock_api()
  fphd_config(username = "analyst", password = "secret")

  fphd_area_types()

  expect_equal(authorization(last_request()), "Basic YW5hbHlzdDpzZWNyZXQ=")
})

test_that("no credentials are sent when none are set", {
  last_request <- mock_api()

  fphd_area_types()

  expect_null(authorization(last_request()))
})

test_that("an error shows the API's explanation", {
  mock_api(
    '{"error": "unknown_parameter", "detail": "Unknown parameter indicatr."}',
    status = 400,
    content_type = "application/problem+json"
  )

  expect_error(fphd_area_types(), "Unknown parameter indicatr.")
})

test_that("a 401 without credentials says how to give them", {
  mock_api("Unauthorized", status = 401, content_type = "text/plain")

  expect_error(fphd_area_types(), "fphd_config(username = , password = )", fixed = TRUE)
})

test_that("a 401 with credentials says the API rejected them", {
  mock_api("Unauthorized", status = 401, content_type = "text/plain")
  fphd_config(username = "analyst", password = "wrong")

  expect_error(fphd_area_types(), "rejected the username and password")
})

test_that("a username without a password is an error", {
  mock_api()
  fphd_config(username = "analyst")

  expect_error(fphd_area_types(), "both a username and a password")
})
