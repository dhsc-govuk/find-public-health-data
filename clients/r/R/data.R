#' Get indicator values
#'
#' Calls `/v0/data`, which returns one row per value. Every response has the same columns,
#' whatever you ask for.
#'
#' Every argument narrows the result, apart from `include`, which adds related areas. Leave an
#' argument out for every value it would filter. A request returns every breakdown unless you
#' filter it. An empty string in a dimension's argument keeps the rows not broken down by that
#' dimension, so `sex = ""` is persons only and `sex = c("m", "")` is males and persons.
#'
#' Arguments that take several values take a vector, such as `area = c("E06000047",
#' "E92000001")`. Dates are ISO 8601 strings at any precision, such as `"2020"` or
#' `"2020-04"`, or `Date` objects.
#'
#' @param indicator Indicator short ids. Leave out for every indicator.
#' @param topic Only indicators in any of these topics or subtopics, by slug from
#'   [fphd_topics()].
#' @param indicator_type Only indicators of any of these types, by slug from
#'   [fphd_indicator_types()].
#' @param life_stage Only indicators in any of these life stages, by slug from
#'   [fphd_life_stages()].
#' @param risk_factor Only indicators related to any of these risk factors, by slug from
#'   [fphd_risk_factors()].
#' @param breakdown_available Only indicators broken down by any of these dimensions, by slug
#'   from [fphd_dimensions()]. This chooses whole indicators, not rows.
#' @param framework Only indicators in any of these frameworks, by slug from
#'   [fphd_frameworks()].
#' @param value_type Only indicators with any of these value types, by slug from
#'   [fphd_value_types()].
#' @param source Only indicators from any of these data sources, by slug from
#'   [fphd_sources()].
#' @param area Area codes. Can't be combined with `area_type`.
#' @param area_type Every area of this type, by slug from [fphd_area_types()]. Can't be
#'   combined with `area`.
#' @param parent Only areas within this area. Needs `area_type`.
#' @param boundaries Areas as they stood on this date, rather than at the most recent
#'   boundaries. Needs `area_type`.
#' @param include Adds areas related to the ones in `area`: any of `"parents"`, `"siblings"`
#'   and `"statistical-neighbours"`.
#' @param from Leaves out periods that end before this date. Can't be used with `latest`.
#' @param to Leaves out periods that end after this date.
#' @param latest Only the N most recent periods of each indicator, for each area type.
#' @param benchmark What `compared_to_benchmark` compares each area with: `"england"`, the
#'   default, or an area type, such as `"regions"`.
#' @param sex,age,deprivation,ethnicity,socioeconomic_group,religion,sexuality Only these
#'   values of the dimension. An empty string keeps the rows not broken down by it.
#' @param age_from,age_under Only age bands wholly within this range, as ISO 8601 durations
#'   such as `"P50Y"`.
#' @param deprivation_groups Only deciles (`10`) or quintiles (`5`).
#' @param deprivation_scheme,ethnicity_scheme,socioeconomic_group_scheme,religion_scheme,sexuality_scheme
#'   Only these schemes of the dimension, by slug from [fphd_dimension()].
#' @param category1_type Only these custom dimensions. An empty string keeps rows with no
#'   custom dimension.
#' @param category1 Only these custom dimension values. Use with `category1_type`.
#' @returns A tibble, one row per value.
#' @seealso The API's reference, in its OpenAPI document at `/v0/openapi.yaml`, describes
#'   every argument and column in full.
#' @examples
#' \dontrun{
#' # Under-75 mortality for County Durham, latest period, persons only
#' fphd_data(indicator = 108, area = "E06000047", latest = 1, sex = "", deprivation = "")
#' }
#' @export
fphd_data <- function(
  indicator = NULL,
  topic = NULL,
  indicator_type = NULL,
  life_stage = NULL,
  risk_factor = NULL,
  breakdown_available = NULL,
  framework = NULL,
  value_type = NULL,
  source = NULL,
  area = NULL,
  area_type = NULL,
  parent = NULL,
  boundaries = NULL,
  include = NULL,
  from = NULL,
  to = NULL,
  latest = NULL,
  benchmark = NULL,
  sex = NULL,
  age = NULL,
  age_from = NULL,
  age_under = NULL,
  deprivation = NULL,
  deprivation_groups = NULL,
  deprivation_scheme = NULL,
  ethnicity = NULL,
  ethnicity_scheme = NULL,
  socioeconomic_group = NULL,
  socioeconomic_group_scheme = NULL,
  religion = NULL,
  religion_scheme = NULL,
  sexuality = NULL,
  sexuality_scheme = NULL,
  category1_type = NULL,
  category1 = NULL
) {
  get_table("data", as.list(environment()))
}
