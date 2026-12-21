#' List the values that choose indicators
#'
#' Each function calls one route, named here with its operation in the API reference:
#'
#' - `fphd_topics()` calls `GET /v0/topics`, `listTopics`.
#' - `fphd_indicator_types()` calls `GET /v0/indicator-types`, `listIndicatorTypes`.
#' - `fphd_life_stages()` calls `GET /v0/life-stages`, `listLifeStages`.
#' - `fphd_risk_factors()` calls `GET /v0/risk-factors`, `listRiskFactors`.
#' - `fphd_frameworks()` calls `GET /v0/frameworks`, `listFrameworks`.
#' - `fphd_value_types()` calls `GET /v0/value-types`, `listValueTypes`.
#' - `fphd_sources()` calls `GET /v0/sources`, `listSources`.
#'
#' Their slugs fill in the argument of the same name in [fphd_data()] and [fphd_indicators()].
#'
#' @param q,slug Query parameters of the same name.
#' @returns A tibble, one row per value.
#' @seealso [fphd-package] for how arguments are sent, and where to find the API reference.
#' @family routes
#' @examplesIf !is.null(getOption("fphd.url")) || nzchar(Sys.getenv("FPHD_API_URL"))
#' fphd_topics(q = "smoking")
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
