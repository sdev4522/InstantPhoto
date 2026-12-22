<?php

namespace App\Filament\Widgets;

use App\Models\AppConfig;
use App\Models\PrintJob;
use App\Models\Subscription;
use App\Models\User;
use Filament\Widgets\StatsOverviewWidget;
use Filament\Widgets\StatsOverviewWidget\Stat;

class TurantPhotoStatsOverview extends StatsOverviewWidget
{
    protected function getStats(): array
    {
        $totalUsers = User::query()->count();
        $active7d = PrintJob::query()
            ->where('created_at', '>=', now()->subDays(7))
            ->distinct('user_id')
            ->count('user_id');
        $active30d = PrintJob::query()
            ->where('created_at', '>=', now()->subDays(30))
            ->distinct('user_id')
            ->count('user_id');
        $printsToday = PrintJob::query()
            ->whereDate('created_at', today())
            ->count();

        $activePaidSubs = Subscription::query()
            ->where('status', 'active')
            ->whereIn('plan', ['basic', 'pro'])
            ->where(function ($q): void {
                $q->whereNull('ends_at')->orWhere('ends_at', '>', now());
            })
            ->get();

        $priceBasic = AppConfig::getInt('price_basic', 99);
        $pricePro = AppConfig::getInt('price_pro', 199);

        $paidCount = $activePaidSubs->pluck('user_id')->unique()->count();
        $mrr = $activePaidSubs->sum(fn (Subscription $sub) => $sub->plan === 'pro' ? $pricePro : $priceBasic);
        $conversion = $totalUsers > 0 ? round(($paidCount / $totalUsers) * 100, 1) : 0;

        return [
            Stat::make('Total Users', number_format($totalUsers))
                ->description("Active: {$active7d} (7d) / {$active30d} (30d)"),
            Stat::make('Prints Today', number_format($printsToday))
                ->description('Metadata only (no photos stored)'),
            Stat::make('Paid Shops', number_format($paidCount))
                ->description("{$conversion}% free → paid"),
            Stat::make('Estimated MRR', '₹'.number_format($mrr))
                ->description('Active Basic/Pro plans'),
        ];
    }
}
