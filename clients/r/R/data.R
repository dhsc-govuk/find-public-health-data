#' Get indicator values
#'
#' Calls `GET /v0/data`, `getData` in the API reference.
#'
#' An empty string in a dimension's argument keeps the rows not broken down by that dimension.
#'
#' @param indicator,topic,indicator_type,life_stage,risk_factor Choose indicators.
#' @param breakdown_available,framework,value_type,source Choose indicators.
#' @param area,area_type,parent,boundaries,include Choose areas.
#' @param from,to,latest Choose periods.
#' @param benchmark Chooses what each value is compared with.
#' @param sex,age,age_from,age_under Choose breakdowns by sex and age.
#' @param deprivation,deprivation_groups,deprivation_scheme Choose breakdowns by deprivation.
#' @param ethnicity,ethnicity_scheme,religion,religion_scheme,sexuality,sexuality_scheme Choose
#'   breakdowns by ethnicity, religion and sexuality.
#' @param socioeconomic_group,socioeconomic_group_scheme Choose breakdowns by socioeconomic group.
#' @param category1_type,category1 Choose breakdowns by a custom dimension.
#' @returns A tibble, one row per value.
#' @seealso [fphd-package] for how arguments are sent, and where to find the API reference.
#' @family routes
#' @examplesIf !is.null(getOption("fphd.url")) || nzchar(Sys.getenv("FPHD_API_URL"))
#' # Under-75 mortality for County Durham, latest period, persons only
#' fphd_data(indicator = 108, area = "E06000047", latest = 1, sex = "", deprivation = "")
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
