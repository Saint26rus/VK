import { handleCheckout } from "./store.ts";
declare const Deno: {
  env: { get: (key: string) => string | undefined };
  serve: (handler: (request: Request) => Promise<Response>) => void;
};
Deno.serve((request) => handleCheckout(request, (key) => Deno.env.get(key)));
