<?php

namespace App\Services;

use App\Models\AppConfig;
use App\Models\Device;
use App\Models\QuotaLedger;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class QuotaService
{
    public function adjust(User $user, string $type, int $sheetsDelta, ?string $reference = null): QuotaLedger
    {
        return DB::transaction(function () use ($user, $type, $sheetsDelta, $reference): QuotaLedger {
            $latest = QuotaLedger::query()
                ->where('user_id', $user->id)
                ->lockForUpdate()
                ->latest('id')
                ->first();

            $currentBalance = $latest?->balance_after ?? 0;

            return QuotaLedger::query()->create([
                'user_id' => $user->id,
                'type' => $type,
                'sheets_delta' => $sheetsDelta,
                'balance_after' => $currentBalance + $sheetsDelta,
                'reference' => $reference,
            ]);
        });
    }

    public function grantInitialFreeQuota(User $user, ?string $deviceId = null): bool
    {
        return DB::transaction(function () use ($user, $deviceId): bool {
            $alreadyGrantedToUser = QuotaLedger::query()
                ->where('user_id', $user->id)
                ->where('type', 'free_grant')
                ->exists();

            if ($alreadyGrantedToUser) {
                return false;
            }

            if ($deviceId !== null && $deviceId !== '') {
                $deviceClaimed = Device::query()
                    ->where('device_id', $deviceId)
                    ->where('free_quota_granted', true)
                    ->exists();

                if ($deviceClaimed) {
                    return false;
                }
            }

            $freeSheets = AppConfig::getInt('free_sheets', 20);
            if ($freeSheets <= 0) {
                return false;
            }

            $this->adjust($user, 'free_grant', $freeSheets, 'initial_signup');

            if ($deviceId !== null && $deviceId !== '') {
                Device::query()
                    ->where('user_id', $user->id)
                    ->where('device_id', $deviceId)
                    ->update(['free_quota_granted' => true]);
            }

            return true;
        });
    }

    public function graceLimit(): int
    {
        return AppConfig::getInt('quota_grace_sheets', 5);
    }

    public function canPrint(User $user): bool
    {
        if ($user->hasPaidPlan()) {
            return true;
        }

        return $user->quotaBalance() > -$this->graceLimit();
    }

    public function debitForPrint(User $user, int $printJobId, int $sheets = 1, bool $allowOverdraft = false): ?QuotaLedger
    {
        if ($user->hasPaidPlan()) {
            return null;
        }

        $debit = max(1, $sheets);

        return DB::transaction(function () use ($user, $printJobId, $debit, $allowOverdraft): ?QuotaLedger {
            $latest = QuotaLedger::query()
                ->where('user_id', $user->id)
                ->lockForUpdate()
                ->latest('id')
                ->first();

            $currentBalance = $latest?->balance_after ?? 0;

            if (! $allowOverdraft && $currentBalance <= -$this->graceLimit()) {
                return null;
            }

            return QuotaLedger::query()->create([
                'user_id' => $user->id,
                'type' => 'print_debit',
                'sheets_delta' => -$debit,
                'balance_after' => $currentBalance - $debit,
                'reference' => "print_job:{$printJobId}",
            ]);
        });
    }
}
