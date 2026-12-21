#' List indicators
#'
#' Calls `GET /v0/indicators`, `listIndicators` in the API reference.
#'
#' @param q,short_id,topic,indicator_type,life_stage,risk_factor,breakdown_available,framework
#'   Query parameters of the same name.
#' @param value_type,source,area_type,area,from,to,updated_since Query parameters of the same name.
#' @returns A tibble, one row per indicator.
#' @seealso [fphd-package] for how arguments are sent, and where to find the API reference.
#' @family routes
#' @examplesIf !is.null(getOption("fphd.url")) || nzchar(Sys.getenv("FPHD_API_URL"))
#' fphd_indicators(q = "obesity")
#' @export
fphd_indicators <- function(
  q = NULL,
  short_id = NULL,
  topic = NULL,
  indicator_type = NULL,
  life_stage = NULL,
  risk_factor = NULL,
  breakdown_available = NULL,
  framework = NULL,
  value_type = NULL,
  source = NULL,
  area_type = NULL,
  area = NULL,
  from = NULL,
  to = NULL,
  updated_since = NULL
) {
  get_table("indicators", as.list(environment()))
}

#' Get an indicator's metadata
#'
#' Calls `GET /v0/indicators/{indicator}`, `getIndicator` in the API reference.
#'
#' @param indicator The indicator's short id or slug.
#' @returns A list.
#' @seealso [fphd-package] for how arguments are sent, and where to find the API reference.
#' @family routes
#' @examplesIf !is.null(getOption("fphd.url")) || nzchar(Sys.getenv("FPHD_API_URL"))
#' fphd_indicator(108)$breakdowns_available
#' @export
fphd_indicator <- function(indicator) {
  get_json(c("indicators", indicator))
}
