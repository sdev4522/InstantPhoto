<?php

use App\Http\Controllers\Console\AuthController;
use App\Http\Controllers\Console\DashboardController;
use App\Http\Controllers\Console\OpsController;
use App\Http\Controllers\Console\UserController;
use App\Http\Middleware\ConsoleRole;
use App\Http\Middleware\HandleInertiaRequests;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

/*
| Admin v2 ("Console"): Inertia + React. Filament stays at /admin until this is signed off.
*/
Route::prefix('console')->name('console.')->middleware(HandleInertiaRequests::class)->group(function () {
    Route::middleware('guest:admin')->group(function () {
        Route::get('/login', [AuthController::class, 'show'])->name('login');
        Route::post('/login', [AuthController::class, 'login'])->name('login.post');
    });

    Route::middleware(['auth:admin', ConsoleRole::class])->group(function () {
        Route::post('/logout', [AuthController::class, 'logout'])->name('logout');
        Route::get('/', fn () => redirect()->route(auth('admin')->user()->isSuperAdmin() ? 'console.dashboard' : 'console.users'));
        Route::get('/users', [UserController::class, 'index'])->name('users');
        Route::get('/users/{user}', [UserController::class, 'show'])->name('users.show');
        Route::post('/users/{user}/quota', [UserController::class, 'quota'])->name('users.quota');
        Route::post('/users/{user}/block', [UserController::class, 'block'])->name('users.block');
        Route::get('/support', [OpsController::class, 'support'])->name('support');
        Route::post('/support/{ticket}', [OpsController::class, 'reply'])->name('support.reply');

        Route::middleware(ConsoleRole::class.':super_admin')->group(function () {
            Route::get('/dashboard', DashboardController::class)->name('dashboard');
            Route::post('/users/{user}/plan', [UserController::class, 'plan'])->name('users.plan');
            Route::get('/payments', [OpsController::class, 'payments'])->name('payments');
            Route::get('/referrals', [OpsController::class, 'referrals'])->name('referrals');
            Route::get('/printers', [OpsController::class, 'printers'])->name('printers');
            Route::get('/config', [OpsController::class, 'config'])->name('config');
            Route::post('/config', [OpsController::class, 'saveConfig'])->name('config.save');
            Route::get('/broadcast', [OpsController::class, 'broadcast'])->name('broadcast');
            Route::post('/broadcast', [OpsController::class, 'sendBroadcast'])->name('broadcast.send');
        });
    });
});
