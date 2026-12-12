// Fail closed: no client request can create a real payment or grant entitlement.
export function POST() {
  return Response.json(
    {
      code: "CHECKOUT_NOT_CONFIGURED",
      message: "Реальная оплата ещё не подключена.",
    },
    { status: 503 },
  );
}
