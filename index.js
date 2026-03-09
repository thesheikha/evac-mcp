import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import Amadeus from "amadeus";
import dotenv from "dotenv";
dotenv.config();

// ── Express app ──────────────────────────
const app = express();
app.use(express.json());

// ── Amadeus client ───────────────────────
const amadeus = new Amadeus({
  clientId: process.env.AMADEUS_CLIENT_ID,
  clientSecret: process.env.AMADEUS_CLIENT_SECRET,
});

// ── MCP Server ───────────────────────────
const server = new McpServer({ name: "evac-travel-tools", version: "2.0.0" });

// ── TOOL 1: Search flights ───────────────
server.tool(
  "get_flight_offers",
  "Search live flights between two airports on a specific date",
  {
    origin:      z.string().describe("IATA code e.g. DXB"),
    destination: z.string().describe("IATA code e.g. LHR"),
    date:        z.string().describe("YYYY-MM-DD"),
    adults:      z.number().default(1),
  },
  async ({ origin, destination, date, adults }) => {
    try {
      const response = await amadeus.shopping.flightOffersSearch.get({
        originLocationCode:      origin,
        destinationLocationCode: destination,
        departureDate:           date,
        adults:                  String(adults),
        max:                     "15",
      });
      return { content: [{ type: "text", text: JSON.stringify(response.data) }] };
    } catch (e) {
      return { content: [{ type: "text", text: JSON.stringify({ error: e.message }) }] };
    }
  }
);

// ── TOOL 2: Confirm flight price ─────────
server.tool(
  "confirm_flight_price",
  "Confirm current live price and seat availability for a specific flight offer",
  {
    flight_offer: z.string().describe("Flight offer object as a JSON string"),
  },
  async ({ flight_offer }) => {
    try {
      const response = await amadeus.shopping.flightOffers.pricing.post(
        JSON.stringify({
          data: {
            type: "flight-offers-pricing",
            flightOffers: [JSON.parse(flight_offer)],
          },
        })
      );
      return { content: [{ type: "text", text: JSON.stringify(response.data) }] };
    } catch (e) {
      return { content: [{ type: "text", text: JSON.stringify({ error: e.message }) }] };
    }
  }
);

// ── TOOL 3: Real-time flight status ──────
server.tool(
  "get_flight_status",
  "Get real-time departure and arrival status for a specific flight",
  {
    carrier_code:  z.string().describe("Airline code e.g. EK"),
    flight_number: z.string().describe("Flight number e.g. 001"),
    date:          z.string().describe("YYYY-MM-DD"),
  },
  async ({ carrier_code, flight_number, date }) => {
    try {
      const response = await amadeus.schedule.flights.get({
        carrierCode:             carrier_code,
        flightNumber:            flight_number,
        scheduledDepartureDate:  date,
      });
      return { content: [{ type: "text", text: JSON.stringify(response.data) }] };
    } catch (e) {
      return { content: [{ type: "text", text: JSON.stringify({ error: e.message }) }] };
    }
  }
);

// ── TOOL 4: Airport search ────────────────
server.tool(
  "search_airport",
  "Search for airport information by city or airport name",
  {
    keyword: z.string().describe("City or airport name e.g. Dubai"),
  },
  async ({ keyword }) => {
    try {
      const response = await amadeus.referenceData.locations.get({
        keyword,
        subType: "AIRPORT",
      });
      return { content: [{ type: "text", text: JSON.stringify(response.data) }] };
    } catch (e) {
      return { content: [{ type: "text", text: JSON.stringify({ error: e.message }) }] };
    }
  }
);

// ── TOOL 5: Cheapest flight dates ─────────
server.tool(
  "get_cheapest_dates",
  "Find the cheapest available dates to fly a specific route",
  {
    origin:      z.string().describe("IATA code e.g. DXB"),
    destination: z.string().describe("IATA code e.g. LHR"),
  },
  async ({ origin, destination }) => {
    try {
      const response = await amadeus.shopping.flightDates.get({
        origin,
        destination,
      });
      return { content: [{ type: "text", text: JSON.stringify(response.data) }] };
    } catch (e) {
      return { content: [{ type: "text", text: JSON.stringify({ error: e.message }) }] };
    }
  }
);

// ── TOOL 6: Flight inspiration ────────────
server.tool(
  "get_flight_destinations",
  "Find all available destinations and cheapest prices from an origin airport",
  {
    origin:   z.string().describe("IATA code e.g. DXB"),
    maxPrice: z.number().optional().describe("Maximum price filter"),
  },
  async ({ origin, maxPrice }) => {
    try {
      const params = { origin };
      if (maxPrice) params.maxPrice = String(maxPrice);
      const response = await amadeus.shopping.flightDestinations.get(params);
      return { content: [{ type: "text", text: JSON.stringify(response.data) }] };
    } catch (e) {
      return { content: [{ type: "text", text: JSON.stringify({ error: e.message }) }] };
    }
  }
);

// ── Routes ────────────────────────────────
app.post("/mcp", async (req, res) => {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  res.on("close", () => transport.close());
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

app.get("/health", (_, res) => res.json({ status: "ok", version: "2.0.0" }));

// ── Start ─────────────────────────────────
app.listen(process.env.PORT || 3001, () =>
  console.log("EVAC MCP server v2 running")
);