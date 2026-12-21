<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AppConfig;
use App\Models\PrintJob;
use App\Services\QuotaService;
use App\Services\ReferralService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class PrintController extends Controller
{
    public function __construct(
        private readonly QuotaService $quotaService,
        private readonly ReferralService $referralService,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $jobs = $request->user()
            ->printJobs()
            ->latest('id')
            ->limit(50)
            ->get();

        return response()->json(['jobs' => $jobs]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'count' => ['required', 'integer', 'min:1', 'max:256'],
            'sheets' => ['nullable', 'integer', 'min:1', 'max:100'],
            'paper' => ['required', 'in:4x6,a4'],
            'preset' => ['nullable', 'string', 'max:48'],
            'size_preset' => ['nullable', 'string', 'max:48'],
            'status' => ['nullable', 'in:queued,printing,done,failed'],
            'printer_name' => ['nullable', 'string', 'max:160'],
            'device_id' => ['nullable', 'string', 'max:128'],
            'client_id' => ['nullable', 'string', 'max:128'],
            'client_job_id' => ['nullable', 'string', 'max:128'],
            'printed_at' => ['nullable', 'date'],
        ]);

        $user = $request->user();
        $clientJobId = $validated['client_id'] ?? $validated['client_job_id'] ?? null;
        $sheets = (int) ($validated['sheets'] ?? 1);

        if ($clientJobId !== null) {
            $existing = PrintJob::query()
                ->where('user_id', $user->id)
                ->where('client_job_id', $clientJobId)
                ->first();

            if ($existing !== null) {
                return response()->json([
                    'job' => $existing,
                    'quota_balance' => $user->quotaBalance(),
                    'duplicate' => true,
                ]);
            }
        }

        if (! $this->quotaService->canPrint($user)) {
            return response()->json([
                'message' => 'Free sheet quota exhausted. Please upgrade to continue printing.',
                'error' => 'quota_exceeded',
                'quota_balance' => $user->quotaBalance(),
            ], 402);
        }

        $job = DB::transaction(function () use ($user, $validated, $clientJobId, $sheets): PrintJob {
            $job = PrintJob::query()->create([
                'user_id' => $user->id,
                'device_id' => $validated['device_id'] ?? null,
                'client_job_id' => $clientJobId,
                'count' => $validated['count'],
                'sheets' => $sheets,
                'paper' => $validated['paper'],
                'size_preset' => $validated['size_preset'] ?? $validated['preset'] ?? 'passport_35x45',
                'status' => $validated['status'] ?? 'queued',
                'printer_name' => $validated['printer_name'] ?? null,
                'printed_at' => $validated['printed_at'] ?? null,
            ]);

            $this->quotaService->debitForPrint($user, $job->id, $sheets, false);

            return $job;
        });

        $this->referralService->handleFirstPrint($user);

        return response()->json([
            'job' => $job,
            'quota_balance' => $user->quotaBalance(),
        ], 201);
    }

    public function sync(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'jobs' => ['required', 'array', 'min:1', 'max:100'],
            'jobs.*.client_id' => ['nullable', 'string', 'max:128', 'required_without:jobs.*.client_job_id'],
            'jobs.*.client_job_id' => ['nullable', 'string', 'max:128', 'required_without:jobs.*.client_id'],
            'jobs.*.count' => ['required', 'integer', 'min:1', 'max:256'],
            'jobs.*.sheets' => ['nullable', 'integer', 'min:1', 'max:100'],
            'jobs.*.paper' => ['required', 'in:4x6,a4'],
            'jobs.*.preset' => ['nullable', 'string', 'max:48'],
            'jobs.*.size_preset' => ['nullable', 'string', 'max:48'],
            'jobs.*.status' => ['required', 'in:queued,printing,held,done,failed,unknown,cancelled'],
            'jobs.*.printer_name' => ['nullable', 'string', 'max:160'],
            'jobs.*.device_id' => ['nullable', 'string', 'max:128'],
            'jobs.*.printed_at' => ['nullable', 'date'],
            // Print-route metadata (no photo, no IP, no token)
            'jobs.*.kind' => ['nullable', 'in:new,reprint,test'],
            'jobs.*.parent_id' => ['nullable', 'string', 'max:128'],
            'jobs.*.route' => ['nullable', 'in:ipp,helper,system,gallery'],
            'jobs.*.copies' => ['nullable', 'integer', 'min:1', 'max:10'],
            'jobs.*.printer_model' => ['nullable', 'string', 'max:160'],
            'jobs.*.profile_id' => ['nullable', 'string', 'max:64'],
            'jobs.*.error' => ['nullable', 'string', 'max:48'],
            'jobs.*.attempts' => ['nullable', 'integer', 'min:0', 'max:1000'],
        ]);

        $user = $request->user();
        $synced = 0;
        $skipped = 0;
        $createdJobs = [];

        DB::transaction(function () use ($user, $validated, &$synced, &$skipped, &$createdJobs): void {
            foreach ($validated['jobs'] as $item) {
                $clientJobId = $item['client_id'] ?? $item['client_job_id'];
                $sheets = (int) ($item['sheets'] ?? 1);
                $printedAt = isset($item['printed_at']) ? Carbon::parse($item['printed_at']) : null;

                $job = PrintJob::query()
                    ->where('user_id', $user->id)
                    ->where('client_job_id', $clientJobId)
                    ->lockForUpdate()
                    ->first();

                if ($job !== null) {
                    // Idempotent: the only change a resync may make is a not-yet-done job becoming done
                    // (e.g. "unknown" confirmed by the operator) → debit exactly once.
                    if ($job->status === 'done' || $item['status'] !== 'done') {
                        $skipped++;

                        continue;
                    }
                    $job->fill(['status' => 'done', 'printed_at' => $printedAt ?? $job->printed_at ?? now(), 'error' => null])->save();
                } else {
                    $job = PrintJob::query()->create([
                        'user_id' => $user->id,
                        'device_id' => $item['device_id'] ?? null,
                        'client_job_id' => $clientJobId,
                        'count' => $item['count'],
                        'sheets' => $sheets,
                        'paper' => $item['paper'],
                        'size_preset' => $item['size_preset'] ?? $item['preset'] ?? 'passport_35x45',
                        'status' => $item['status'],
                        'kind' => $item['kind'] ?? 'new',
                        'parent_client_id' => $item['parent_id'] ?? null,
                        'route' => $item['route'] ?? null,
                        'copies' => $item['copies'] ?? 1,
                        'printer_name' => $item['printer_name'] ?? null,
                        'printer_model' => $item['printer_model'] ?? null,
                        'profile_id' => $item['profile_id'] ?? null,
                        'error' => $item['error'] ?? null,
                        'attempts' => $item['attempts'] ?? 0,
                        'printed_at' => $printedAt,
                    ]);
                }

                // Only physically printed jobs cost quota; failed/unknown/held never do (until confirmed done).
                if ($job->status === 'done' && ! $job->debited && $this->isChargeable($user->id, $job)) {
                    $this->quotaService->debitForPrint($user, $job->id, $job->sheets, true);
                    $job->forceFill(['debited' => true, 'debited_sheets' => $job->sheets])->save();
                }

                $createdJobs[] = $job;
                $synced++;
            }
        });

        if ($synced > 0) {
            $this->referralService->handleFirstPrint($user);
        }

        return response()->json([
            'synced' => $synced,
            'skipped' => $skipped,
            'quota_balance' => $user->quotaBalance(),
            'jobs' => $createdJobs,
        ]);
    }

    /**
     * Server-side billing rule (the phone's own flag is never trusted):
     * calibration/test sheets are free; a reprint within N minutes of its synced, done original is free.
     */
    private function isChargeable(int $userId, PrintJob $job): bool
    {
        if ($job->kind === 'test') {
            return false;
        }
        if ($job->kind !== 'reprint' || $job->parent_client_id === null) {
            return true;
        }
        $parent = PrintJob::query()
            ->where('user_id', $userId)
            ->where('client_job_id', $job->parent_client_id)
            ->where('status', 'done')
            ->where('kind', '!=', 'test')
            ->first();
        if ($parent === null || $parent->printed_at === null || $job->printed_at === null) {
            return true;
        }
        $minutes = AppConfig::getInt('free_reprint_minutes', 10);
        $diff = $parent->printed_at->diffInSeconds($job->printed_at, false);

        return ! ($diff >= 0 && $diff <= $minutes * 60);
    }
}
