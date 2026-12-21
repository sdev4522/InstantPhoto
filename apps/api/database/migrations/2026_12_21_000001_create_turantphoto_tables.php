<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('devices', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('platform', 20)->default('android');
            $table->string('device_id', 128)->index();
            $table->string('fcm_token')->nullable();
            $table->string('app_version', 32)->nullable();
            $table->boolean('free_quota_granted')->default(false);
            $table->timestamps();

            $table->unique(['user_id', 'device_id']);
        });

        Schema::create('otp_codes', function (Blueprint $table) {
            $table->id();
            $table->string('mobile', 15)->index();
            $table->string('code_hash');
            $table->timestamp('expires_at');
            $table->timestamp('consumed_at')->nullable();
            $table->unsignedTinyInteger('attempts')->default(0);
            $table->timestamps();
        });

        Schema::create('subscriptions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('plan', 20)->default('free')->index();
            $table->string('status', 20)->default('active')->index();
            $table->timestamp('starts_at')->nullable();
            $table->timestamp('ends_at')->nullable();
            $table->string('razorpay_subscription_id')->nullable()->index();
            $table->string('play_purchase_token')->nullable()->index();
            $table->timestamps();
        });

        Schema::create('quota_ledger', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('type', 32)->index();
            $table->integer('sheets_delta');
            $table->integer('balance_after');
            $table->string('reference')->nullable()->index();
            $table->timestamps();

            $table->index(['user_id', 'id']);
        });

        Schema::create('print_jobs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('device_id', 128)->nullable();
            $table->string('client_job_id', 128)->nullable();
            $table->unsignedSmallInteger('count');
            $table->unsignedSmallInteger('sheets')->default(1);
            $table->string('paper', 16);
            $table->string('size_preset', 48)->default('passport_35x45');
            $table->string('status', 20)->default('queued')->index();
            $table->string('printer_name')->nullable();
            $table->timestamp('printed_at')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'client_job_id']);
            $table->index(['user_id', 'created_at']);
        });

        Schema::create('referrals', function (Blueprint $table) {
            $table->id();
            $table->foreignId('referrer_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('referee_id')->unique()->constrained('users')->cascadeOnDelete();
            $table->string('status', 20)->default('installed')->index();
            $table->timestamp('rewarded_at')->nullable();
            $table->timestamps();
        });

        Schema::create('payments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->decimal('amount', 10, 2);
            $table->string('currency', 3)->default('INR');
            $table->string('method', 24);
            $table->string('plan', 20)->nullable();
            $table->string('gateway_payment_id')->nullable()->index();
            $table->string('status', 20)->default('pending')->index();
            $table->string('invoice_no', 64)->nullable()->unique();
            $table->timestamps();
        });

        Schema::create('helper_pairings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('helper_id', 128);
            $table->string('pairing_token_hash');
            $table->json('printer_profile')->nullable();
            $table->timestamp('last_seen_at')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'helper_id']);
        });

        Schema::create('app_config', function (Blueprint $table) {
            $table->string('key', 64)->primary();
            $table->json('value');
            $table->string('description')->nullable();
            $table->timestamps();
        });

        Schema::create('support_tickets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->text('message');
            $table->string('status', 20)->default('open')->index();
            $table->text('reply')->nullable();
            $table->timestamps();
        });

        Schema::create('admin_users', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('email')->unique();
            $table->string('password');
            $table->string('role', 24)->default('support');
            $table->rememberToken();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('admin_users');
        Schema::dropIfExists('support_tickets');
        Schema::dropIfExists('app_config');
        Schema::dropIfExists('helper_pairings');
        Schema::dropIfExists('payments');
        Schema::dropIfExists('referrals');
        Schema::dropIfExists('print_jobs');
        Schema::dropIfExists('quota_ledger');
        Schema::dropIfExists('subscriptions');
        Schema::dropIfExists('otp_codes');
        Schema::dropIfExists('devices');
    }
};
