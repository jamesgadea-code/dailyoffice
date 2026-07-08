// Daily Office sync API — stores the whole record as one JSON blob in Redis.
// Requires: a Redis database connected in Vercel (Storage tab) and a PASSCODE env var.

const REDIS_URL =
  process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN =
  process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = "iz-data";

async function redis(cmd) {
  const r = await fetch(REDIS_URL, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + REDIS_TOKEN,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(cmd),
  });
  if (!r.ok) throw new Error("redis " + r.status);
  return (await r.json()).result;
}

function empty() {
  return { summary: {}, days: {} };
}

module.exports = async (req, res) => {
  try {
    if (!REDIS_URL || !REDIS_TOKEN) {
      return res.status(500).json({
        error:
          "Storage not configured. In Vercel: Storage tab -> create/connect a Redis database to this project, then redeploy.",
      });
    }
    if (!process.env.PASSCODE) {
      return res.status(500).json({
        error:
          "PASSCODE not set. In Vercel: Settings -> Environment Variables -> add PASSCODE, then redeploy.",
      });
    }
    const pass = req.headers["x-passcode"] || "";
    if (pass !== process.env.PASSCODE) {
      return res.status(401).json({ error: "unauthorized" });
    }

    if (req.method === "GET") {
      const raw = await redis(["GET", KEY]);
      return res.status(200).json(raw ? JSON.parse(raw) : empty());
    }

    if (req.method === "POST") {
      const body = req.body || {};
      const raw = await redis(["GET", KEY]);
      const data = raw ? JSON.parse(raw) : empty();

      if (body.import && body.import.summary) {
        // One-time migration from a device's local record: fill gaps only.
        const im = body.import;
        Object.keys(im.summary || {}).forEach((d) => {
          if (!data.summary[d]) data.summary[d] = im.summary[d];
        });
        Object.keys(im.days || {}).forEach((d) => {
          if (!data.days[d]) data.days[d] = im.days[d];
        });
      } else {
        const { date, c, t, p } = body;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
          return res.status(400).json({ error: "bad date" });
        }
        data.days[date] = {
          c: Array.isArray(c) ? c.slice(0, 12) : [],
          t: Number(t) || 3,
        };
        data.summary[date] = { p: Math.max(0, Math.min(1, Number(p) || 0)) };
      }

      await redis(["SET", KEY, JSON.stringify(data)]);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: "method not allowed" });
  } catch (e) {
    return res.status(500).json({ error: "server error" });
  }
};
