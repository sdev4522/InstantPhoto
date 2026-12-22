<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\ConfigController;
use App\Http\Controllers\Api\HelperController;
use App\Http\Controllers\Api\PlayWebhookController;
use App\Http\Controllers\Api\PrintController;
use App\Http\Controllers\Api\PrinterController;
use App\Http\Controllers\Api\ProfileController;
use App\Http\Controllers\Api\ReferralController;
use App\Http\Controllers\Api\SubscriptionController;
use App\Http\Controllers\Api\SupportController;
use App\Http\Middleware\EnsureUserActive;
use Illuminate\Support\Facades\Route;

// Public endpoints
Route::get('/config', [ConfigController::class, 'config']);
Route::get('/plans', [ConfigController::class, 'plans']);

Route::prefix('auth')->middleware('throttle:otp')->group(function (): void {
    Route::post('/send-otp', [AuthController::class, 'sendOtp']);
    Route::post('/verify-otp', [AuthController::class, 'verifyOtp']);
});

Route::post('/webhooks/google-play', PlayWebhookController::class)->middleware('throttle:120,1');

// Authenticated endpoints (Sanctum)
Route::middleware(['auth:sanctum', EnsureUserActive::class])->group(function (): void {
    Route::post('/auth/logout', [AuthController::class, 'logout']);

    Route::get('/me', [ProfileController::class, 'me']);
    Route::patch('/me', [ProfileController::class, 'update']);
    Route::delete('/me', [ProfileController::class, 'destroy']);
    Route::post('/me/push-token', [ProfileController::class, 'pushToken']); // Play/App Store: in-app account deletion

    Route::get('/prints', [PrintController::class, 'index']);
    Route::post('/prints', [PrintController::class, 'store']);
    Route::post('/prints/sync', [PrintController::class, 'sync']);

    Route::post('/subscription/create', [SubscriptionController::class, 'create']);
    Route::post('/subscription/verify', [SubscriptionController::class, 'verify']);

    Route::post('/referral/apply', [ReferralController::class, 'apply']);
    Route::get('/referral/stats', [ReferralController::class, 'stats']);

    Route::post('/helper/pair', [HelperController::class, 'pair']); // 410 Gone (LAN-only pairing)
    Route::post('/printers/report', [PrinterController::class, 'report']);

    Route::get('/support', [SupportController::class, 'index']);
    Route::post('/support', [SupportController::class, 'store']);
});
