#!/usr/bin/env node
import { Oxint } from "./index.js";
const [command, ...args] = process.argv.slice(2);
if (!command || command === "help" || command === "--help") {
  console.log(`OXINT CLI — set OXINT_API_KEY in your environment\n\noxint account\noxint health\noxint usage\noxint search <query>\noxint address <country> [state] [city] [count]\noxint enrich <ip|domain|ssl|ifsc|pincode> <value>\n\nOptional: OXINT_API_BASE_URL. Billable commands make live requests.`);
  process.exit(0);
}
try {
  const client = new Oxint({ apiKey: process.env.OXINT_API_KEY, ...(process.env.OXINT_API_BASE_URL ? { baseUrl: process.env.OXINT_API_BASE_URL } : {}) });
  let result;
  if (command === "account") result = await client.account();
  else if (command === "health") result = await client.health();
  else if (command === "usage") result = await client.usage();
  else if (command === "search" && args[0]) result = await client.search({ query: args.join(" "), mode: "smart", limit: 100 });
  else if (command === "address" && args[0]) result = await client.tools({ action: "address", country: args[0].toUpperCase(), ...(args[1] ? { state: args[1] } : {}), ...(args[2] ? { city: args[2] } : {}), ...(args[3] ? { count: Number(args[3]) } : {}) });
  else if (command === "enrich" && args[0] && args[1]) result = await client.enrich({ type: args[0], value: args[1] });
  else throw new Error("Unknown command or missing arguments. Run oxint --help.");
  console.log(JSON.stringify(result, null, 2));
} catch (err) { console.error(err.message || "Request failed"); process.exitCode = 1; }
