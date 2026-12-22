<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable([
    'user_id',
    'device_id',
    'client_job_id',
    'count',
    'sheets',
    'paper',
    'size_preset',
    'status',
    'printer_name',
    'printed_at',
])]
class PrintJob extends Model
{
    protected function casts(): array
    {
        return [
            'count' => 'integer',
            'sheets' => 'integer',
            'printed_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
