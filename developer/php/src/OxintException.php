<?php
namespace Oxint;
class OxintException extends \RuntimeException {
    public function __construct(string $message, public ?int $status = null, public ?string $apiCode = null, public ?string $requestId = null) { parent::__construct($message); }
}
