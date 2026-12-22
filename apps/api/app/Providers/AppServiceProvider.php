<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // General API: per user (or IP when signed out).
        RateLimiter::for('api', fn (Request $r) => Limit::perMinute(120)->by($r->user()?->id ?: $r->ip()));
        // OTP: stop SMS pumping (toll fraud) across many numbers from one IP, and OTP guessing.
        RateLimiter::for('otp', fn (Request $r) => [
            Limit::perMinute(5)->by('otp-m:'.$r->ip()),
            Limit::perHour(30)->by('otp-h:'.$r->ip()),
        ]);
    }
}
