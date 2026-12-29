#' List dimensions
#'
#' Calls `GET /v0/dimensions`, `listDimensions` in the API reference.
#'
#' @param slug Query parameters of the same name.
#' @returns A tibble, one row per dimension.
#' @seealso [fphd-package] for how arguments are sent, and where to find the API reference.
#' @family routes
#' @export
fphd_dimensions <- function(slug = NULL) {
  get_table("dimensions", as.list(environment()))
}

#' Get a dimension
#'
#' Calls `GET /v0/dimensions/{dimension}`, `getDimension` in the API reference.
#'
#' @param dimension The dimension's slug, such as `"sex"`.
#' @returns A list.
#' @seealso [fphd-package] for how arguments are sent, and where to find the API reference.
#' @family routes
#' @examplesIf !is.null(getOption("fphd.url")) || nzchar(Sys.getenv("FPHD_API_URL"))
#' fphd_dimension("sex")$values
#' @export
fphd_dimension <- function(dimension) {
  get_json(c("dimensions", dimension))
}

#' Get a dimension's scheme
#'
#' Calls `GET /v0/dimensions/{dimension}/schemes/{scheme}`, `getScheme` in the API reference.
#'
#' @param dimension The dimension's slug, such as `"deprivation"`.
#' @param scheme The scheme's slug.
#' @returns A list.
#' @seealso [fphd-package] for how arguments are sent, and where to find the API reference.
#' @family routes
#' @examplesIf !is.null(getOption("fphd.url")) || nzchar(Sys.getenv("FPHD_API_URL"))
#' fphd_dimension_scheme("deprivation", "imd2019-county-ua-2023")
#' @export
fphd_dimension_scheme <- function(dimension, scheme) {
  get_json(c("dimensions", dimension, "schemes", scheme))
}
