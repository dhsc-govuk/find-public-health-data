#' List the values that choose indicators
#'
#' Each function calls the route that lists one group of values. Their slugs fill in the
#' argument of the same name in [fphd_data()] and [fphd_indicators()].
#'
#' Topics have subtopics, whose slugs are their topic's slug, two hyphens and their own.
#'
#' @param slug Only these values, by slug.
#' @param q Search text. Matches by name and description.
#' @returns A tibble, one row per value.
#' @examples
#' \dontrun{
#' fphd_topics(q = "smoking")
#' }
#' @name lookups
NULL

#' @rdname lookups
#' @export
fphd_topics <- function(q = NULL, slug = NULL) {
  get_table("topics", as.list(environment()))
}

#' @rdname lookups
#' @export
fphd_indicator_types <- function(slug = NULL) {
  get_table("indicator-types", as.list(environment()))
}

#' @rdname lookups
#' @export
fphd_life_stages <- function(slug = NULL) {
  get_table("life-stages", as.list(environment()))
}

#' @rdname lookups
#' @export
fphd_risk_factors <- function(slug = NULL) {
  get_table("risk-factors", as.list(environment()))
}

#' @rdname lookups
#' @export
fphd_frameworks <- function(slug = NULL) {
  get_table("frameworks", as.list(environment()))
}

#' @rdname lookups
#' @export
fphd_value_types <- function(slug = NULL) {
  get_table("value-types", as.list(environment()))
}

#' @rdname lookups
#' @export
fphd_sources <- function(q = NULL, slug = NULL) {
  get_table("sources", as.list(environment()))
}
