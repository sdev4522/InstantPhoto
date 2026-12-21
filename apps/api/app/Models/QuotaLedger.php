<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable([
    'user_id',
    'type',
    'sheets_delta',
    'balance_after',
    'reference',
])]
class QuotaLedger extends Model
{
    protected $table = 'quota_ledger';

    protected function casts(): array
    {
        return [
            'sheets_delta' => 'integer',
            'balance_after' => 'integer',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
