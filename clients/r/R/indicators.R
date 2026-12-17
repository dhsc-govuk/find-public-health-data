#' List indicators
#'
#' Calls `/v0/indicators`, which lists a summary of each indicator. An indicator matches if
#' it has any of the values given for an argument, and must match every argument given.
#'
#' @inheritParams fphd_data
#' @param q Search text. Matches indicators by name, short id, slug, topic and tags.
#' @param short_id Only these indicators, by short id.
#' @param area_type Only indicators with data for any of these area types.
#' @param area Only indicators with data for any of these areas, by code.
#' @param from Only indicators with data for a period that ends on or after this date.
#' @param to Only indicators with data for a period that ends on or before this date.
#' @param updated_since Only indicators whose data was published on or after this date.
#' @returns A tibble, one row per indicator.
#' @examples
#' \dontrun{
#' fphd_indicators(q = "obesity")
#' fphd_indicators(topic = "mortality-and-life-expectancy")
#' }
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
#' Calls `/v0/indicators/{indicator}`, which returns an indicator's full metadata: its
#' definition and methods, the periods and area types it has data for, and the breakdowns
#' available.
#'
#' @param indicator The indicator's short id or slug.
#' @returns A list.
#' @examples
#' \dontrun{
#' fphd_indicator(108)$breakdowns_available
#' }
#' @export
fphd_indicator <- function(indicator) {
  get_json(c("indicators", indicator))
}
