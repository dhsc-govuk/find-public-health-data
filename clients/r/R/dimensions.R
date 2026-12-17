#' List dimensions
#'
#' Calls `/v0/dimensions`. A dimension is a way a value can be broken down, such as sex or
#' deprivation. Its slug is the [fphd_data()] argument that filters it.
#'
#' @param slug Only these dimensions, by slug.
#' @returns A tibble, one row per dimension.
#' @export
fphd_dimensions <- function(slug = NULL) {
  get_table("dimensions", as.list(environment()))
}

#' Get a dimension
#'
#' Calls `/v0/dimensions/{dimension}`, which returns a dimension with its values and schemes.
#'
#' @param dimension The dimension's slug, such as `"sex"`.
#' @returns A list.
#' @export
fphd_dimension <- function(dimension) {
  get_json(c("dimensions", dimension))
}

#' Get a dimension's scheme
#'
#' Calls `/v0/dimensions/{dimension}/schemes/{scheme}`, which returns how a scheme was
#' built, such as how areas were ranked into deprivation deciles.
#'
#' @param dimension The dimension's slug, such as `"deprivation"`.
#' @param scheme The scheme's slug.
#' @returns A list.
#' @examples
#' \dontrun{
#' fphd_dimension_scheme("deprivation", "imd2019-county-ua-2023")
#' }
#' @export
fphd_dimension_scheme <- function(dimension, scheme) {
  get_json(c("dimensions", dimension, "schemes", scheme))
}
