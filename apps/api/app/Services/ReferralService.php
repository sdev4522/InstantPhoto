<?php

namespace App\Services;

use App\Models\AppConfig;
use App\Models\Referral;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

class ReferralService
{
    public function __construct(private readonly QuotaService $quotaService) {}

    public function applyCode(User $referee, string $code): Referral
    {
        $normalizedCode = strtoupper(trim($code));

        if ($referee->referred_by !== null || Referral::query()->where('referee_id', $referee->id)->exists()) {
            throw new InvalidArgumentException('Referral code already applied.');
        }

        $referrer = User::query()
            ->where('referral_code', $normalizedCode)
            ->first();

        if ($referrer === null) {
            throw new InvalidArgumentException('Invalid referral code.');
        }

        if ($referrer->id === $referee->id) {
            throw new InvalidArgumentException('You cannot use your own referral code.');
        }

        return DB::transaction(function () use ($referrer, $referee): Referral {
            $referee->update(['referred_by' => $referrer->id]);

            return Referral::query()->create([
                'referrer_id' => $referrer->id,
                'referee_id' => $referee->id,
                'status' => 'installed',
            ]);
        });
    }

    public function handleFirstPrint(User $referee): bool
    {
        $flags = AppConfig::getValue('feature_flags', []);
        if (is_array($flags) && array_key_exists('referral_enabled', $flags) && ! $flags['referral_enabled']) {
            return false;
        }

        return DB::transaction(function () use ($referee): bool {
            $referral = Referral::query()
                ->where('referee_id', $referee->id)
                ->lockForUpdate()
                ->first();

            if ($referral === null || $referral->status === 'rewarded') {
                return false;
            }

            $monthlyCap = AppConfig::getInt('referral_monthly_cap', 5);
            $rewardSheets = AppConfig::getInt('referral_reward_sheets', 20);

            $usedThisMonth = Referral::query()
                ->where('referrer_id', $referral->referrer_id)
                ->where('status', 'rewarded')
                ->where('rewarded_at', '>=', now()->startOfMonth())
                ->count();

            if ($usedThisMonth >= $monthlyCap) {
                $referral->update(['status' => 'first_print']);

                return false;
            }

            $referrer = User::query()->find($referral->referrer_id);
            if ($referrer === null || $rewardSheets <= 0) {
                return false;
            }

            $this->quotaService->adjust($referrer, 'referral_bonus', $rewardSheets, "referral:{$referral->id}:referrer");
            $this->quotaService->adjust($referee, 'referral_bonus', $rewardSheets, "referral:{$referral->id}:referee");

            $referral->update([
                'status' => 'rewarded',
                'rewarded_at' => now(),
            ]);

            return true;
        });
    }

    public function statsFor(User $user): array
    {
        $rewardSheets = AppConfig::getInt('referral_reward_sheets', 20);
        $monthlyCap = AppConfig::getInt('referral_monthly_cap', 5);

        $invited = Referral::query()->where('referrer_id', $user->id)->count();
        $rewarded = Referral::query()
            ->where('referrer_id', $user->id)
            ->where('status', 'rewarded')
            ->count();

        $monthlyUsed = Referral::query()
            ->where('referrer_id', $user->id)
            ->where('status', 'rewarded')
            ->where('rewarded_at', '>=', now()->startOfMonth())
            ->count();

        $earnedSheets = (int) $user->quotaLedger()
            ->where('type', 'referral_bonus')
            ->sum('sheets_delta');

        return [
            'referral_code' => $user->referral_code,
            'invited' => $invited,
            'rewarded' => $rewarded,
            'earned_sheets' => $earnedSheets,
            'reward_per_referral' => $rewardSheets,
            'monthly_rewards_used' => $monthlyUsed,
            'monthly_cap' => $monthlyCap,
        ];
    }
}
