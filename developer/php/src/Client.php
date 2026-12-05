<?php
namespace Oxint;
class Client {
    private string $apiKey;
    private string $baseUrl;
    public function __construct(string $apiKey, ?string $baseUrl = null, int $timeout = 65) {
        $baseUrl = $baseUrl ?? (getenv('OXINT_API_BASE_URL') ?: 'https://oxint.vercel.app/api/v1');
        if ($apiKey === '') throw new \InvalidArgumentException('An API key is required');
        $url = parse_url($baseUrl);
        if (!$url || empty($url['host']) || isset($url['user']) || isset($url['pass']) || isset($url['query']) || isset($url['fragment']) || !(($url['scheme'] ?? '') === 'https' || (($url['scheme'] ?? '') === 'http' && in_array($url['host'], ['localhost','127.0.0.1','[::1]'], true)))) throw new \InvalidArgumentException('Use HTTPS except for local testing');
        $this->apiKey = $apiKey; $this->baseUrl = rtrim($baseUrl, '/'); $this->timeout = $timeout;
    }
    private int $timeout;
    private function request(string $endpoint, ?array $body = null, ?string $idempotencyKey = null, array $params = []): array {
        $url = $this->baseUrl . '/' . $endpoint . ($params ? '?' . http_build_query($params) : '');
        $headers = ['Authorization: Bearer ' . $this->apiKey, 'Accept: application/json'];
        if ($body !== null) $headers[] = 'Content-Type: application/json';
        if ($idempotencyKey) $headers[] = 'Idempotency-Key: ' . $idempotencyKey;
        $curl = curl_init($url);
        curl_setopt_array($curl, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false, CURLOPT_TIMEOUT => $this->timeout, CURLOPT_HTTPHEADER => $headers]);
        if ($body !== null) { curl_setopt($curl, CURLOPT_POST, true); curl_setopt($curl, CURLOPT_POSTFIELDS, json_encode($body, JSON_THROW_ON_ERROR)); }
        $raw = curl_exec($curl); $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE); curl_close($curl);
        if ($raw === false) throw new OxintException('Could not reach OXINT');
        $data = json_decode($raw, true);
        if (!is_array($data)) throw new OxintException('Could not read an OXINT response', $status);
        if ($status < 200 || $status >= 300) throw new OxintException($data['error'] ?? 'OXINT request failed', $status, $data['code'] ?? null, $data['requestId'] ?? null);
        if (!array_key_exists('oxintAttribution', $data)) $data['oxintAttribution'] = 'https://t.me/thatonearyan';
        return $data;
    }
    public function account(): array { return $this->request('account'); }
    public function health(): array { return $this->request('health'); }
    public function usage(int $limit = 25, ?string $cursor = null): array { return $this->request('usage', null, null, array_filter(['limit'=>$limit, 'cursor'=>$cursor], fn($v)=>$v!==null)); }
    public function estimate(array $input): array { return $this->request('estimate', $input); }
    public function search(array $input, ?string $idempotencyKey = null): array { return $this->request('search', $input, $idempotencyKey); }
    public function enrich(array $input, ?string $idempotencyKey = null): array { return $this->request('enrich', $input, $idempotencyKey); }
    public function tools(array $input, ?string $idempotencyKey = null): array { return $this->request('tools', $input, $idempotencyKey); }
}
