import { useState, useEffect, useRef } from 'react';
import { createClient } from 'graphql-ws';
import { createChart, ColorType, CandlestickSeries } from 'lightweight-charts';
import './App.css';

const CONNECTION_URL = "wss://gr-staging-v2.streaming.covalenthq.com/graphql";
const API_KEY = import.meta.env.VITE_GOLDRUSH_API_KEY;

const SUBSCRIPTION_QUERY = `
  subscription {
    ohlcvCandlesForToken(
      chain_name: BASE_MAINNET
      token_addresses: ["0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b"]
      interval: ONE_MINUTE
      timeframe: ONE_HOUR
    ) {
      timestamp
      open
      high
      low
      close
      chain_name
      base_token {
        contract_ticker_symbol
      }
    }
  }
`;

// Gauge Component
const Gauge = ({ value, label, max = 1000 }) => {
  const radius = 90;
  const circumference = Math.PI * radius; // Half circle arc length would be calculated based on usage
  // Actually, for a semi-circle gauge:
  // We usually set dasharray to create the arc.
  // Let's use a standard implementation: 
  // Path for 180 degrees arc.
  const percentage = Math.min(Math.max(value / max, 0), 1);
  const offset = circumference * (1 - percentage);

  return (
    <div className="gauge-card">
      <div className="gauge-title">{label}</div>
      <svg className="gauge-svg" viewBox="0 0 200 110">
        {/* Background Arc */}
        <path
          className="gauge-bg-arc"
          d="M 10 100 A 90 90 0 0 1 190 100" // Start at (10,100), radius 90, end at (190,100)
        />
        {/* Foreground Arc */}
        <path
          className="gauge-arc"
          d="M 10 100 A 90 90 0 0 1 190 100"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="gauge-value">
        <span className="value-display">
          {value === null ? '--' : Math.round(value)}
        </span>
        <span className="unit-display">milliseconds</span>
      </div>
    </div>
  );
};

const ChartComponent = ({ data }) => {
  const chartContainerRef = useRef();

  useEffect(() => {
    if (!data || data.length === 0) return;

    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: '#0d0d0d' },
        textColor: 'rgba(255, 255, 255, 0.9)',
      },
      grid: {
        vertLines: { color: '#333' },
        horzLines: { color: '#333' },
      },
      width: chartContainerRef.current.clientWidth,
      height: 400,
    });

    const candlestickSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#26a69a',
      downColor: '#ef5350',
      borderVisible: false,
      wickUpColor: '#26a69a',
      wickDownColor: '#ef5350',
    });

    candlestickSeries.setData(data);
    chart.timeScale().fitContent();

    const handleResize = () => {
      chart.applyOptions({ width: chartContainerRef.current.clientWidth });
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
    };
  }, [data]);

  return <div ref={chartContainerRef} className="chart-container" />;
};

function App() {
  const [connectLatency, setConnectLatency] = useState(null);
  const [ttfb, setTtfb] = useState(null);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const [chartData, setChartData] = useState([]);
  const [tokenDetails, setTokenDetails] = useState(null);

  const clientRef = useRef(null);

  const runTest = () => {
    if (!API_KEY) {
      setError("API Key not found in .env");
      return;
    }

    setConnectLatency(null);
    setTtfb(null);
    setStatus('connecting');
    setError(null);
    setChartData([]);
    setTokenDetails(null);

    if (clientRef.current) {
      clientRef.current.dispose();
    }

    const scriptStart = Date.now();
    let subscriptionStart = null;
    let firstMessage = false;

    const client = createClient({
      url: CONNECTION_URL,
      connectionParams: {
        GOLDRUSH_API_KEY: API_KEY,
      },
      shouldRetry: () => false,
      lazy: false,
      on: {
        opened: () => {
          const latency = Date.now() - scriptStart;
          setConnectLatency(latency);
          setStatus('connected');
          subscriptionStart = Date.now();
          subscribe();
        },
        closed: () => { },
        error: (err) => {
          console.error(err);
          setError("WebSocket Error");
          setStatus('error');
        }
      },
    });

    clientRef.current = client;

    const subscribe = () => {
      setStatus('measuring');
      client.subscribe(
        { query: SUBSCRIPTION_QUERY },
        {
          next: (response) => {
            if (!firstMessage) {
              firstMessage = true;
              const time = Date.now() - subscriptionStart;
              setTtfb(time);
              setStatus('done');

              const rawData = response?.data?.ohlcvCandlesForToken;
              if (Array.isArray(rawData) && rawData.length > 0) {
                // Extract token details from the first item
                const firstItem = rawData[0];
                setTokenDetails({
                  chain: firstItem.chain_name,
                  symbol: firstItem.base_token?.contract_ticker_symbol
                });

                const formattedData = rawData
                  .map(d => ({
                    time: new Date(d.timestamp).getTime() / 1000,
                    open: d.open,
                    high: d.high,
                    low: d.low,
                    close: d.close,
                  }))
                  .sort((a, b) => a.time - b.time);

                const uniqueData = formattedData.filter((v, i, a) =>
                  a.findIndex(t => t.time === v.time) === i
                );

                setChartData(uniqueData);
              }

              setTimeout(() => {
                client.dispose();
                clientRef.current = null;
              }, 500);
            }
          },
          error: (err) => {
            console.error(err);
            setError("Subscription Error");
            setStatus('error');
          },
          complete: () => { },
        }
      );
    };
  };

  useEffect(() => {
    return () => {
      if (clientRef.current) {
        clientRef.current.dispose();
      }
    };
  }, []);

  return (
    <div className="dashboard">
      <header className="header">
        <h1 className="title">
          {tokenDetails
            ? `Stream Latency for $${tokenDetails.symbol} on Base Mainnet`
            : 'Stream Latency for OHLCV Tokens'}
        </h1>
        <div className="subtitle">
          <span
            className={`status-indicator ${status === 'connected' || status === 'measuring' || status === 'done' ? 'status-connected' : 'status-disconnected'}`}
          />
          {status === 'idle' ? 'Ready to test' : status.charAt(0).toUpperCase() + status.slice(1)}
        </div>
      </header>

      <div className="gauges-grid">
        <Gauge
          value={connectLatency}
          label="Connection Latency"
          max={500} // Expecting low latency < 500ms
        />
        <Gauge
          value={ttfb}
          label="Time to First Byte"
          max={2000} // Expecting < 2s
        />
      </div>

      <div className="controls">
        <button className="btn primary" onClick={runTest} disabled={status === 'connecting' || status === 'measuring'}>
          {status === 'idle' || status === 'done' || status === 'error' ? 'Run Latency Test' : 'Testing...'}
        </button>
      </div>

      <div className="chart-box">
        {chartData.length > 0 ? (
          <ChartComponent data={chartData} />
        ) : (
          <div className="chart-placeholder">
            {status === 'measuring' ? 'Fetching market data...' : 'Run test to see chart data'}
          </div>
        )}
      </div>

      {error && <div style={{ color: 'var(--error-color)', marginTop: '1rem' }}>{error}</div>}
    </div>
  );
}

export default App;
