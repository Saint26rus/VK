// A browser demo never issues real installation access or consumes a server trial.
export function POST() {
  return Response.json(
    {
      code: "TRIAL_NOT_CONFIGURED",
      message: "Настоящая пробная установка ещё не подключена.",
    },
    { status: 503 },
  );
}
