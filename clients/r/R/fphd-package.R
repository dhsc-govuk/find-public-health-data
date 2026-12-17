#' fphd: Find Public Health Data API client
#'
#' Each function calls one route of version 0 of the Find Public Health Data API. Tables come
#' back as tibbles, read from the API's CSV. Single resources, such as one indicator's
#' metadata, come back as lists, read from its JSON. The package doesn't process the data
#' further.
#'
#' Version 0 of the API can change without notice until private beta ends.
#'
#' @section Configuration:
#' The package reads three environment variables, which you can set in `.Renviron`:
#'
#' - `FPHD_API_URL`: the API's address, without `/v0`. It defaults to the development
#'   environment, `https://api.dev.find-public-health-data.uk`.
#' - `FPHD_API_USERNAME` and `FPHD_API_PASSWORD`: the credentials you were given. The API
#'   asks for them during private beta.
#'
#' @section Errors:
#' The API rejects a request it would otherwise have to guess at, such as one with a date
#' that doesn't exist. The error message gives its explanation. A filter that matches nothing
#' returns an empty tibble.
#'
#' @keywords internal
"_PACKAGE"
