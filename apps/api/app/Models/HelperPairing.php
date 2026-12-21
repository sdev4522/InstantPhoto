<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable([
    'user_id',
    'helper_id',
    'pairing_token_hash',
    'printer_profile',
    'last_seen_at',
])]
#[Hidden(['pairing_token_hash'])]
class HelperPairing extends Model
{
    protected function casts(): array
    {
        return [
            'printer_profile' => 'array',
            'last_seen_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
