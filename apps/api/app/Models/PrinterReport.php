<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Per-shop printer profile telemetry = live compatibility matrix (metadata only). */
#[Fillable([
    'user_id', 'profile_id', 'route', 'printer_model', 'paper', 'scale_correction', 'offset_x_mm', 'offset_y_mm',
    'calibrated_at', 'helper_version', 'ok_jobs', 'failed_jobs', 'last_error',
])]
class PrinterReport extends Model
{
    protected function casts(): array
    {
        return [
            'scale_correction' => 'float',
            'offset_x_mm' => 'float',
            'offset_y_mm' => 'float',
            'calibrated_at' => 'datetime',
            'ok_jobs' => 'integer',
            'failed_jobs' => 'integer',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
