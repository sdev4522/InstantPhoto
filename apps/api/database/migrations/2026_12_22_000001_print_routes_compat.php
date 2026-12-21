<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Print routes compat (printer-helper-final-architecture.md, pc-helper-build-spec.md):
 * job metadata for the free-reprint rule + printer telemetry. No photos, IPs or tokens are ever stored.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('print_jobs', function (Blueprint $table) {
            $table->string('kind', 16)->default('new')->after('status');
            $table->string('parent_client_id', 128)->nullable()->after('kind');
            $table->string('route', 16)->nullable()->after('parent_client_id');
            $table->unsignedTinyInteger('copies')->default(1)->after('route');
            $table->string('printer_model', 160)->nullable()->after('printer_name');
            $table->string('profile_id', 64)->nullable()->after('printer_model');
            $table->string('error', 48)->nullable()->after('profile_id');
            $table->unsignedSmallInteger('attempts')->default(0)->after('error');
            $table->boolean('debited')->default(false)->after('attempts');
            $table->unsignedSmallInteger('debited_sheets')->default(0)->after('debited');
        });

        Schema::create('printer_reports', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('profile_id', 64);
            $table->string('route', 16);
            $table->string('printer_model', 160)->nullable()->index();
            $table->string('paper', 16)->nullable();
            $table->decimal('scale_correction', 6, 4)->nullable();
            $table->decimal('offset_x_mm', 6, 2)->nullable();
            $table->decimal('offset_y_mm', 6, 2)->nullable();
            $table->timestamp('calibrated_at')->nullable();
            $table->string('helper_version', 32)->nullable();
            $table->unsignedInteger('ok_jobs')->default(0);
            $table->unsignedInteger('failed_jobs')->default(0);
            $table->string('last_error', 48)->nullable();
            $table->timestamps();
            $table->unique(['user_id', 'profile_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('printer_reports');
        Schema::table('print_jobs', function (Blueprint $table) {
            $table->dropColumn(['kind', 'parent_client_id', 'route', 'copies', 'printer_model', 'profile_id', 'error', 'attempts', 'debited', 'debited_sheets']);
        });
    }
};
