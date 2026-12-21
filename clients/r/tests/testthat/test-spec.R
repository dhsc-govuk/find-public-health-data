# These tests keep the package in step with the API. They compare each function's arguments with
# the parameters the API's OpenAPI document gives for its route.

spec_path <- function() {
  path <- Sys.getenv(
    "FPHD_OPENAPI_SPEC",
    test_path("../../../../packages/public-api-features/openapi.yaml")
  )
  if (!file.exists(path)) {
    # The spec is in the repository, not in the package, so a check of the built package can't
    # find it. CI runs these tests in the repository, where it must be found.
    if (nzchar(Sys.getenv("CI"))) {
      stop("The OpenAPI document isn't at ", path)
    }
    skip("The OpenAPI document isn't available")
  }
  path
}

# The yaml package reads YAML 1.1, where an example such as `90366,93553` is an integer with
# a thousands separator. Reading integers as strings avoids a warning for each one.
read_spec <- function() yaml::read_yaml(spec_path(), handlers = list(int = identity))

# The function that calls each v0 route.
routes <- c(
  "/v0/data" = "fphd_data",
  "/v0/indicators" = "fphd_indicators",
  "/v0/indicators/{indicator}" = "fphd_indicator",
  "/v0/areas" = "fphd_areas",
  "/v0/areas/{code}" = "fphd_area",
  "/v0/area-types" = "fphd_area_types",
  "/v0/topics" = "fphd_topics",
  "/v0/indicator-types" = "fphd_indicator_types",
  "/v0/life-stages" = "fphd_life_stages",
  "/v0/risk-factors" = "fphd_risk_factors",
  "/v0/frameworks" = "fphd_frameworks",
  "/v0/value-types" = "fphd_value_types",
  "/v0/sources" = "fphd_sources",
  "/v0/dimensions" = "fphd_dimensions",
  "/v0/dimensions/{dimension}" = "fphd_dimension",
  "/v0/dimensions/{dimension}/schemes/{scheme}" = "fphd_dimension_scheme"
)

# Routes the package leaves out. `/v0/data/metadata` describes the CSV columns for tools that
# read CSV on the Web metadata, which R users don't need.
not_covered <- c("/v0/data/metadata")

parameter_names <- function(spec, path) {
  lapply(spec$paths[[path]]$get$parameters, function(parameter) {
    if (!is.null(parameter[["$ref"]])) {
      parameter <- spec$components$parameters[[basename(parameter[["$ref"]])]]
    }
    if (parameter[["in"]] == "header") NULL else parameter$name
  }) |>
    unlist()
}

test_that("every v0 route has a function, or is listed as left out", {
  spec <- read_spec()

  expect_setequal(names(spec$paths), c(names(routes), not_covered))
})

for (path in names(routes)) {
  test_that(paste(routes[[path]], "takes the parameters of", path), {
    spec <- read_spec()
    fn <- getExportedValue("fphd", routes[[path]])

    expect_setequal(names(formals(fn)), parameter_names(spec, path))
  })
}
