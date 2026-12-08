export const REGISTRATION_SUBJECT_TRACK_FIXTURE_QUERY_VALUE = "registration-subject-tracks"

export function shouldEnableRegistrationSubjectTrackFixture(
  nodeEnv: string | undefined,
  fixtureValue: string | null | undefined,
) {
  return (nodeEnv === "development" || nodeEnv === "test")
    && fixtureValue === REGISTRATION_SUBJECT_TRACK_FIXTURE_QUERY_VALUE
}
