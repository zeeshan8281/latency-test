// goldrush-stream-latency.js
// Measures:
//  - connect latency: script start -> WS opened
//  - time-to-first-message: subscription start -> first data

import { createClient } from "graphql-ws";

const CONNECTION_URL = "wss://gr-staging-v2.streaming.covalenthq.com/graphql";

// Put your key in env so you don’t commit it
const API_KEY = process.env.GOLDRUSH_API_KEY;
if (!API_KEY) {
    console.error("❌ Set GOLDRUSH_API_KEY env var first");
    process.exit(1);
}

// Same subscription as in the docs
const SUBSCRIPTION_QUERY = `
  subscription {
    ohlcvCandlesForToken(
      chain_name: BASE_MAINNET
      token_addresses: ["0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b"]
      interval: ONE_MINUTE
      timeframe: ONE_HOUR
    ) {
      chain_name
      interval
      timeframe
      timestamp
      open
      high
      low
      close
      volume
      volume_usd
      quote_rate
      quote_rate_usd
      base_token {
        contract_name
        contract_address
        contract_decimals
        contract_ticker_symbol
      }
    }
  }
`;

const scriptStart = Date.now();
let subscriptionStart = null;
let firstMessage = false;

const client = createClient({
    url: CONNECTION_URL,
    connectionParams: {
        // matches the docs: server expects the key in the init payload
        GOLDRUSH_API_KEY: API_KEY,
    },
    shouldRetry: (retries) => retries < 3,
    lazy: false,
    on: {
        connecting: () => {
            console.log("⏳ WebSocket connecting…");
        },
        opened: () => {
            const connectLatency = Date.now() - scriptStart;
            console.log("✅ WebSocket opened");
            console.log(`🔹 Connect latency: ${connectLatency} ms`);

            // start subscription once the socket is open
            subscriptionStart = Date.now();
            startSubscription();
        },
        closed: () => {
            console.log("❌ WebSocket connection closed");
            process.exit(0);
        },
        error: (err) => {
            console.error("⚠️ WebSocket error:", err);
        },
    },
});

function startSubscription() {
    console.log("📡 Starting OHLCV subscription…");

    client.subscribe(
        {
            query: SUBSCRIPTION_QUERY,
        },
        {
            next: (data) => {
                if (!firstMessage) {
                    firstMessage = true;
                    const ttfb = Date.now() - subscriptionStart;
                    console.log("📥 First message received!");
                    console.log(`🔹 Time-to-first-message: ${ttfb} ms\n`);
                    console.log("Sample payload (truncated):");
                    console.log(JSON.stringify(data, null, 2));

                    // you can keep streaming or exit after first message
                    setTimeout(() => {
                        console.log("Done. Closing connection.");
                        client.dispose();
                    }, 1000);
                }
            },
            error: (err) => {
                console.error("Subscription error:", err);
            },
            complete: () => {
                console.log("Subscription completed");
            },
        }
    );
}
