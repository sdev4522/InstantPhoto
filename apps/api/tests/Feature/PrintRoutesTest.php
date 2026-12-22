<?php

namespace Tests\Feature;

use App\Models\AppConfig;
use App\Models\PrinterReport;
use App\Models\PrintJob;
use App\Models\User;
use App\Services\QuotaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Backend compat with both print routes (Wi-Fi IPP direct + PC Helper). */
class PrintRoutesTest extends TestCase
{
    use RefreshDatabase;

    private function userWithQuota(): array
    {
        $user = User::factory()->create();
        app(QuotaService::class)->grantInitialFreeQuota($user); // 20

        return [$user, $user->createToken('t')->plainTextToken];
    }

    private function job(string $id, array $extra = []): array
    {
        return array_merge(['client_id' => $id, 'count' => 8, 'sheets' => 1, 'paper' => '4x6', 'status' => 'done',
            'printed_at' => '2026-12-22T10:00:00+05:30', 'kind' => 'new', 'route' => 'helper'], $extra);
    }

    public function test_free_reprint_within_ten_minutes_and_paid_after(): void
    {
        [, $token] = $this->userWithQuota();
        $this->withToken($token)->postJson('/api/prints/sync', ['jobs' => [
            $this->job('orig-1'),
            $this->job('re-1', ['kind' => 'reprint', 'parent_id' => 'orig-1', 'printed_at' => '2026-12-22T10:06:00+05:30']),
            $this->job('re-2', ['kind' => 'reprint', 'parent_id' => 'orig-1', 'printed_at' => '2026-12-22T10:15:00+05:30']),
        ]])->assertOk()->assertJsonPath('synced', 3)->assertJsonPath('quota_balance', 18); // orig + late reprint

        $this->assertFalse(PrintJob::query()->where('client_job_id', 're-1')->value('debited'));
        $this->assertTrue(PrintJob::query()->where('client_job_id', 're-2')->value('debited'));
    }

    public function test_reprint_claiming_unknown_parent_is_charged(): void
    {
        [, $token] = $this->userWithQuota();
        $this->withToken($token)->postJson('/api/prints/sync', ['jobs' => [
            $this->job('re-x', ['kind' => 'reprint', 'parent_id' => 'does-not-exist']),
        ]])->assertOk()->assertJsonPath('quota_balance', 19);
    }

    public function test_test_sheets_are_never_charged(): void
    {
        [, $token] = $this->userWithQuota();
        $this->withToken($token)->postJson('/api/prints/sync', ['jobs' => [$this->job('cal-1', ['kind' => 'test'])]])
            ->assertOk()->assertJsonPath('quota_balance', 20);
    }

    public function test_unknown_then_done_debits_exactly_once(): void
    {
        [, $token] = $this->userWithQuota();
        $this->withToken($token)->postJson('/api/prints/sync', ['jobs' => [$this->job('u-1', ['status' => 'unknown', 'route' => 'ipp', 'error' => 'LOST_CONTACT'])]])
            ->assertOk()->assertJsonPath('quota_balance', 20);
        $done = ['jobs' => [$this->job('u-1', ['status' => 'done', 'sheets' => 2])]];
        $this->withToken($token)->postJson('/api/prints/sync', $done)->assertOk()->assertJsonPath('synced', 1)->assertJsonPath('quota_balance', 19);
        $this->withToken($token)->postJson('/api/prints/sync', $done)->assertOk()->assertJsonPath('skipped', 1)->assertJsonPath('quota_balance', 19);
        $this->assertSame('done', PrintJob::query()->where('client_job_id', 'u-1')->value('status'));
    }

    public function test_new_fields_are_validated_and_stored(): void
    {
        [, $token] = $this->userWithQuota();
        $this->withToken($token)->postJson('/api/prints/sync', ['jobs' => [$this->job('v-1', ['route' => 'usb-otg'])]])->assertStatus(422);
        $this->withToken($token)->postJson('/api/prints/sync', ['jobs' => [$this->job('v-2', ['copies' => 11])]])->assertStatus(422);
        $this->withToken($token)->postJson('/api/prints/sync', ['jobs' => [
            $this->job('v-3', ['route' => 'ipp', 'copies' => 2, 'printer_model' => 'Canon G3010 series', 'profile_id' => 'p_1', 'attempts' => 1]),
        ]])->assertOk();
        $j = PrintJob::query()->where('client_job_id', 'v-3')->firstOrFail();
        $this->assertSame(['ipp', 2, 'Canon G3010 series', 'p_1'], [$j->route, $j->copies, $j->printer_model, $j->profile_id]);
    }

    public function test_config_exposes_printer_block_and_admin_overrides(): void
    {
        $this->getJson('/api/config')->assertOk()
            ->assertJsonPath('printer.ipp_enabled', true)
            ->assertJsonPath('printer.ipp_blocked_models', [])
            ->assertJsonPath('printer.helper_protocol', 1);
        AppConfig::query()->create(['key' => 'printer', 'value' => ['ipp_blocked_models' => ['HP Smart Tank 515']]]);
        $this->getJson('/api/config')->assertJsonPath('printer.ipp_blocked_models', ['HP Smart Tank 515'])->assertJsonPath('printer.ipp_enabled', true);
    }

    public function test_printer_report_upserts_metadata_only(): void
    {
        [$user, $token] = $this->userWithQuota();
        $payload = ['profile_id' => 'p_1', 'route' => 'helper', 'printer_model' => 'EPSON L805 Series', 'paper' => '4x6',
            'scale_correction' => 1.031, 'offset_x_mm' => 0.5, 'offset_y_mm' => -0.3, 'ok_jobs' => 10, 'failed_jobs' => 1, 'last_error' => 'PAPER_OUT'];
        $this->withToken($token)->postJson('/api/printers/report', $payload)->assertNoContent();
        $this->withToken($token)->postJson('/api/printers/report', array_merge($payload, ['ok_jobs' => 12]))->assertNoContent();
        $this->assertSame(1, PrinterReport::query()->where('user_id', $user->id)->count());
        $this->assertSame(12, PrinterReport::query()->value('ok_jobs'));
        $this->withToken($token)->postJson('/api/printers/report', array_merge($payload, ['scale_correction' => 3]))->assertStatus(422);
    }
}
