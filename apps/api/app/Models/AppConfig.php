<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

#[Fillable(['key', 'value', 'description'])]
class AppConfig extends Model
{
    protected $table = 'app_config';

    protected $primaryKey = 'key';

    public $incrementing = false;

    protected $keyType = 'string';

    protected function casts(): array
    {
        return [
            'value' => 'array',
        ];
    }

    public static function getValue(string $key, mixed $default = null): mixed
    {
        $row = static::query()->find($key);

        if ($row === null) {
            return $default ?? config("turantphoto.defaults.{$key}");
        }

        return $row->value;
    }

    public static function getInt(string $key, int $default = 0): int
    {
        return (int) (static::getValue($key, $default));
    }

    /** Stored printer config merged over defaults, with types enforced (mobile relies on the shape). */
    public static function printerConfig(mixed $stored = null): array
    {
        $d = config('turantphoto.defaults.printer');
        $v = is_array($stored) ? array_merge($d, $stored) : $d;

        return [
            'ipp_enabled' => (bool) $v['ipp_enabled'],
            'ipp_blocked_models' => array_values(array_filter(array_map('strval', (array) $v['ipp_blocked_models']))),
            'helper_protocol' => (int) $v['helper_protocol'],
            'helper_min_version' => (string) $v['helper_min_version'],
            'helper_download_url' => (string) $v['helper_download_url'],
        ];
    }

    public static function publicPayload(): array
    {
        $defaults = config('turantphoto.defaults');
        $rows = static::query()->pluck('value', 'key');

        $flags = $rows->get('feature_flags', $defaults['feature_flags']);
        if (! is_array($flags)) {
            $flags = $defaults['feature_flags'];
        }

        return [
            'free_sheets' => (int) ($rows->get('free_sheets', $defaults['free_sheets'])),
            'prices' => [
                'basic' => (int) ($rows->get('price_basic', $defaults['price_basic'])),
                'pro' => (int) ($rows->get('price_pro', $defaults['price_pro'])),
            ],
            'min_app_version' => (string) ($rows->get('min_app_version', $defaults['min_app_version'])),
            'flags' => $flags,
            'printer' => static::printerConfig($rows->get('printer')),
            'billing' => [
                'provider' => config('turantphoto.payment_driver') === 'play' ? 'play' : 'none',
                'products' => (array) config('services.google_play.products'),
            ],
        ];
    }
}
