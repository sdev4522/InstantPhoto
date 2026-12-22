<?php

namespace App\Http\Controllers\Console;

use App\Http\Controllers\Controller;
use App\Models\PrintJob;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

class PrintsController extends Controller
{
    private function query(Request $r): Builder
    {
        return PrintJob::query()->with('user:id,name,shop_name,mobile')
            ->when($r->query('status'), fn ($q, $v) => $q->where('status', $v))
            ->when($r->query('route'), fn ($q, $v) => $q->where('route', $v))
            ->when($r->query('kind'), fn ($q, $v) => $q->where('kind', $v))
            ->when($r->query('error'), fn ($q, $v) => $q->where('error', $v))
            ->when(trim((string) $r->query('q')), fn ($q, $v) => $q->where(fn ($w) => $w->where('printer_model', 'like', "%{$v}%")
                ->orWhereHas('user', fn ($u) => $u->where('mobile', 'like', "%{$v}%")->orWhere('shop_name', 'like', "%{$v}%"))))
            ->latest('id');
    }

    public function index(Request $request): Response
    {
        return Inertia::render('Prints', [
            'jobs' => $this->query($request)->paginate(30)->withQueryString(),
            'filters' => $request->only(['status', 'route', 'kind', 'error', 'q']),
        ]);
    }

    public function export(Request $request): StreamedResponse
    {
        return response()->streamDownload(function () use ($request) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['id', 'created_at', 'shop', 'mobile', 'photos', 'sheets', 'paper', 'kind', 'route', 'printer_model', 'status', 'error', 'charged']);
            $this->query($request)->limit(20000)->chunk(1000, function ($jobs) use ($out) {
                foreach ($jobs as $j) {
                    fputcsv($out, [$j->id, $j->created_at, $j->user?->shop_name ?: $j->user?->name, $j->user?->mobile, $j->count, $j->sheets, $j->paper, $j->kind, $j->route, $j->printer_model, $j->status, $j->error, $j->debited ? 'yes' : 'no']);
                }
            });
            fclose($out);
        }, 'prints-'.now()->format('Ymd-His').'.csv', ['Content-Type' => 'text/csv']);
    }
}
