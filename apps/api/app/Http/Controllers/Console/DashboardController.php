<?php

namespace App\Http\Controllers\Console;

use App\Http\Controllers\Controller;
use App\Models\AppConfig;
use App\Models\Payment;
use App\Models\PrintJob;
use App\Models\Subscription;
use App\Models\SupportTicket;
use App\Models\User;
use Illuminate\Support\Carbon;
use Inertia\Inertia;
use Inertia\Response;

class DashboardController extends Controller
{
    public function __invoke(): Response
    {
        $now = now();
        $public = AppConfig::publicPayload();
        $activeSubs = Subscription::query()->whereIn('plan', ['basic', 'pro'])->where('status', 'active')
            ->where(fn ($q) => $q->whereNull('ends_at')->orWhere('ends_at', '>', $now));
        $mrr = (clone $activeSubs)->get(['plan'])->sum(fn ($s) => $public['prices'][$s->plan] ?? 0);
        $users = User::query()->count();
        $paidEver = Subscription::query()->whereIn('plan', ['basic', 'pro'])->distinct('user_id')->count('user_id');
        $activeCount = (clone $activeSubs)->count();
        $churned = Subscription::query()->whereIn('plan', ['basic', 'pro'])
            ->whereBetween('ends_at', [$now->copy()->subDays(30), $now])->count();

        $since = $now->copy()->subDays(29)->startOfDay();
        $rows = PrintJob::query()->where('status', 'done')->where('kind', '!=', 'test')
            ->where('created_at', '>=', $since)
            ->selectRaw('DATE(created_at) d, COUNT(*) jobs, SUM(sheets) sheets')->groupBy('d')->get()->keyBy('d');
        $series = [];
        for ($i = 0; $i < 30; $i++) {
            $d = $since->copy()->addDays($i)->toDateString();
            $series[] = ['date' => $d, 'jobs' => (int) ($rows[$d]->jobs ?? 0), 'sheets' => (int) ($rows[$d]->sheets ?? 0)];
        }

        $activeShops = fn (int $days) => PrintJob::query()->where('status', 'done')
            ->where('created_at', '>=', $now->copy()->subDays($days))->distinct('user_id')->count('user_id');

        $routes = PrintJob::query()->where('created_at', '>=', $now->copy()->subDays(30))->whereNotNull('route')
            ->selectRaw("route, COUNT(*) total, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) failed")
            ->groupBy('route')->get()->map(fn ($r) => ['route' => $r->route, 'total' => (int) $r->total, 'failed' => (int) $r->failed]);

        return Inertia::render('Dashboard', [
            'kpi' => [
                'users' => $users,
                'new_users_7d' => User::query()->where('created_at', '>=', $now->copy()->subDays(7))->count(),
                'active_shops_7d' => $activeShops(7),
                'active_shops_30d' => $activeShops(30),
                'mrr' => $mrr,
                'paid_active' => $activeCount,
                'conversion_pct' => $users ? round($paidEver * 100 / $users, 1) : 0,
                'churn_pct' => ($activeCount + $churned) ? round($churned * 100 / ($activeCount + $churned), 1) : 0,
                'revenue_30d' => (float) Payment::query()->whereIn('status', ['paid', 'captured'])->where('created_at', '>=', $now->copy()->subDays(30))->sum('amount'),
                'open_tickets' => SupportTicket::query()->where('status', 'open')->count(),
            ],
            'series' => $series,
            'routes' => $routes,
            'recentUsers' => User::query()->latest('id')->limit(6)->get(['id', 'name', 'shop_name', 'mobile', 'city', 'created_at'])
                ->map(fn ($u) => [...$u->only(['id', 'name', 'shop_name', 'mobile', 'city']), 'created_at' => Carbon::parse($u->created_at)->diffForHumans()]),
        ]);
    }
}
