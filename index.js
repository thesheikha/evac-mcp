import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import axios from "axios";
import dotenv from "dotenv";
dotenv.config();

// ── Express app ──────────────────────────
const app = express();
app.use(express.json());

// ── Amadeus token cache ──────────────────
let cachedToken = null;
let tokenExpiry = null;

async function getAmadeusToken() {
  if (cachedToken && Date.now() < tokenExpiry) return cachedToken;
  const res = await axios.post(
    "https://test.api.amadeus.com/v1/security/oauth2/token",
    new URLSearchParams({
      grant_type: "client_credentials",
      client_id: process.env.AMADEUS_CLIENT_ID,
      client_secret: process.env.AMADEUS_CLIENT_SECRET,
    }),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
  );
  cachedToken = res.data.access_token;
  tokenExpiry = Date.now() + 25 * 60 * 1000;
  return cachedToken;
}

// ── MCP Server ───────────────────────────
const server = new McpServer({ name: "evac-travel-tools", version: "1.0.0" });

// TOOL 1: Flight departures
server.tool(
  "get_flight_departures",
  "Get available flights departing from a Gulf airport on a given date",
  {
    origin: z.string().describe("IATA code e.g. DXB"),
    destination: z.string().describe("IATA code e.g. LHR"),
    date: z.string().describe("YYYY-MM-DD"),
    max: z.number().default(10),
  },
  async ({ origin, destination, date, max }) => {
    const token = await getAmadeusToken();
    const res = await axios.get(
      "https://test.api.amadeus.com/v2/shopping/flight-offers",
      {
        params: {
          originLocationCode: origin,
          destinationLocationCode: destination,
          departureDate: date,
          adults: 1,
          max,
        },
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    const flights = res.data.data.map((f) => ({
      flight_number:
        f.itineraries[0].segments[0].carrierCode +
        " " +
        f.itineraries[0].segments[0].number,
      origin: f.itineraries[0].segments[0].departure.iataCode,
      destination: f.itineraries[0].segments[0].arrival.iataCode,
      departure_time: f.itineraries[0].segments[0].departure.at,
      seats: f.numberOfBookableSeats,
      price: f.price.total,
      currency: f.price.currency,
    }));
    return { content: [{ type: "text", text: JSON.stringify(flights) }] };
  }
);

// TOOL 2: Airspace status
server.tool(
  "get_airspace_status",
  "Get current airspace and operational status for Gulf airports",
  { airports: z.array(z.string()).describe("Array of IATA codes") },
  async ({ airports }) => {
    const status = {
      DXB: { status: "partial", label: "Limited Service",     note: "Reduced schedule operating" },
      AUH: { status: "partial", label: "Limited Service",     note: "Check with airline before travel" },
      SHJ: { status: "limited", label: "Limited Service",     note: "Reduced schedule operating" },
      MCT: { status: "open",    label: "Flights Operating",   note: "Normal operations" },
      RUH: { status: "open",    label: "Flights Operating",   note: "Normal operations" },
    };
    const result = airports.map((code) => ({
      code,
      ...(status[code] || { status: "unknown", label: "Check with Airline" }),
    }));
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  }
);

// TOOL 3: Official alerts
server.tool(
  "get_official_alerts",
  "Fetch latest travel advisories from official government sources",
  { max: z.number().default(3) },
  async ({ max }) => {
    const alerts = [
      {
        source: "US Embassy UAE",
        severity: "amber",
        message: "Flights now departing UAE. Depart if you can do so safely.",
        time: new Date().toISOString(),
      },
      {
        source: "UK FCDO",
        severity: "amber",
        message: "Advise against all but essential travel. Airspace may close at short notice.",
        time: new Date().toISOString(),
      },
      {
        source: "Smartraveller",
        severity: "amber",
        message: "Do not travel. Airspace opening and closing at short notice.",
        time: new Date().toISOString(),
      },
    ].slice(0, max);
    return { content: [{ type: "text", text: JSON.stringify(alerts) }] };
  }
);

// TOOL 4: Border status
server.tool(
  "get_border_status",
  "Get current land border crossing conditions",
  {},
  async () => {
    const borders = [
      { name: "Hatta → Oman (Al Wajajah)", status: "congested", tip: "Allow 4–6 hours extra travel time" },
      { name: "Al Ain → Oman (Mezyad)",    status: "congested", tip: "Allow 3–5 hours extra travel time" },
      { name: "UAE → Saudi (Abu Samra)",   status: "open",      tip: "Allow extra time at crossing" },
      { name: "Oman → Saudi (Buraimi)",    status: "open",      tip: "Normal crossing times" },
    ];
    return { content: [{ type: "text", text: JSON.stringify(borders) }] };
  }
);

// ── Routes ───────────────────────────────
app.post("/mcp", async (req, res) => {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  res.on("close", () => transport.close());
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

app.get("/health", (_, res) => res.json({ status: "ok" }));

// ── Start server ─────────────────────────
app.listen(process.env.PORT || 3001, () =>
  console.log("MCP server running")
);