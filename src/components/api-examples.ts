export const examples = {
  "cURL": `#!/usr/bin/env bash
set -eu
: "\${OXINT_KEY:?Set OXINT_KEY to your own API key}"
base=\${OXINT_API_BASE:-https://oxint.vercel.app/api/v1}
key=$(openssl rand -hex 16)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for attempt in 0 1 2 3; do
  status=$(curl -sS --max-time 60 -D "$tmp/headers" -o "$tmp/body" -w '%{http_code}' \\
    "$base/tools" \\
    -H "Authorization: Bearer $OXINT_KEY" -H "Idempotency-Key: $key" \\
    -H 'Content-Type: application/json' -d '{"action":"address","count":1}')
  if [[ $status != 429 || $attempt == 3 ]]; then cat "$tmp/body"; break; fi
  retry=$(awk 'tolower($1)=="retry-after:" {gsub(/\\r/,"",$2); print $2}' "$tmp/headers")
  [[ $retry =~ ^[0-9]+$ ]] || retry=0
  (( retry <= 30 )) || { cat "$tmp/body"; break; }
  delay=$((1 << attempt))
  (( delay >= retry )) || delay=$retry
  sleep "$delay.$((100 + RANDOM % 900))"
done`,
  "Python": `import os, random, time, uuid
import requests

base = os.environ.get("OXINT_API_BASE", "https://oxint.vercel.app/api/v1").rstrip("/")
headers = {"Authorization": "Bearer " + os.environ["OXINT_KEY"],
           "Idempotency-Key": str(uuid.uuid4())}
for attempt in range(4):
    response = requests.post(base + "/tools", headers=headers,
        json={"action": "address", "count": 1}, timeout=60, allow_redirects=False)
    wait = int(response.headers.get("Retry-After", "0"))
    if response.status_code != 429 or wait > 30 or attempt == 3:
        print(response.status_code, response.json())
        break
    time.sleep(max(wait, 2**attempt) + random.random())`,
  "Node.js": `// Node.js 20+, as an ES module
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const base = process.env.OXINT_API_BASE || "https://oxint.vercel.app/api/v1";
const key = process.env.OXINT_KEY;
if (!key) throw new Error("Set OXINT_KEY to your API key.");
const operation = randomUUID();
for (let attempt = 0; attempt < 4; attempt++) {
  const res = await fetch(base + "/tools", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(60000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json",
      "Idempotency-Key": operation },
    body: JSON.stringify({ action: "address", count: 1 }),
  });
  const body = await res.json();
  const wait = Number(res.headers.get("Retry-After") || 0);
  if (res.status !== 429 || wait > 30 || attempt === 3) {
    console.log(res.status, body);
    break;
  }
  await sleep(1000 * (Math.max(wait, 2 ** attempt) + Math.random()));
}`,
  "Go": `package main

import (
  "bytes"; "crypto/rand"; "encoding/hex"; "fmt"; "io"
  "math/big"; "net/http"; "os"; "strconv"; "time"
)

func main() {
  base := os.Getenv("OXINT_API_BASE")
  if base == "" { base = "https://oxint.vercel.app/api/v1" }
  token := os.Getenv("OXINT_KEY")
  if token == "" { panic("Set OXINT_KEY") }
  id := make([]byte, 16)
  if _, err := rand.Read(id); err != nil { panic(err) }
  client := &http.Client{Timeout: time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
  for attempt := 0; attempt < 4; attempt++ {
    body := bytes.NewBufferString(\`{"action":"address","count":1}\`)
    req, err := http.NewRequest("POST", base + "/tools", body)
    if err != nil { panic(err) }
    req.Header.Set("Authorization", "Bearer " + token)
    req.Header.Set("Content-Type", "application/json")
    req.Header.Set("Idempotency-Key", hex.EncodeToString(id))
    res, err := client.Do(req)
    if err != nil { panic(err) }
    data, err := io.ReadAll(res.Body)
    res.Body.Close()
    if err != nil { panic(err) }
    wait, _ := strconv.Atoi(res.Header.Get("Retry-After"))
    if res.StatusCode != 429 || wait > 30 || attempt == 3 {
      fmt.Println(res.StatusCode, string(data)); break
    }
    if backoff := 1 << attempt; wait < backoff { wait = backoff }
    jitter, err := rand.Int(rand.Reader, big.NewInt(1000))
    if err != nil { panic(err) }
    time.Sleep(time.Duration(wait)*time.Second + time.Duration(jitter.Int64())*time.Millisecond)
  }
}`,
  "PHP": `<?php
$base = getenv('OXINT_API_BASE') ?: 'https://oxint.vercel.app/api/v1';
$key = getenv('OXINT_KEY') ?: throw new RuntimeException('Set OXINT_KEY');
$id = bin2hex(random_bytes(16));
for ($attempt = 0; $attempt < 4; $attempt++) {
    $wait = 0;
    $ch = curl_init($base . '/tools');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 60,
        CURLOPT_POSTFIELDS => '{"action":"address","count":1}',
        CURLOPT_HTTPHEADER => ["Authorization: Bearer $key",
            "Idempotency-Key: $id", "Content-Type: application/json"],
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$wait) {
            if (stripos($line, 'Retry-After:') === 0) $wait = (int)substr($line, 12);
            return strlen($line);
        },
    ]);
    $body = curl_exec($ch);
    if ($body === false) throw new RuntimeException('Request failed');
    $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if ($status !== 429 || $wait > 30 || $attempt === 3) {
        echo $status, " ", $body; break;
    }
    usleep(max($wait, 2 ** $attempt) * 1000000 + random_int(0, 999999));
}`
};

export const signatureExample = `import { createHmac, timingSafeEqual } from "node:crypto";

// Call before parsing JSON. rawBody is the exact Buffer read from the request.
export function verify(rawBody, headers, signingSecret) {
  const ts = headers.get("X-Oxint-Timestamp") || "";
  const sig = headers.get("X-Oxint-Signature") || "";
  if (!/^\\d{10}$/.test(ts) || Math.abs(Date.now()/1000 - Number(ts)) > 300) return false;
  if (!/^v1=[a-f0-9]{64}$/.test(sig)) return false;
  const expected = createHmac("sha256", signingSecret).update(ts + ".").update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(sig.slice(3), "hex"));
}`;
