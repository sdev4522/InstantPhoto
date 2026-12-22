<?php

use App\Http\Controllers\Console\AuthController;
use App\Http\Controllers\Console\DashboardController;
use App\Http\Controllers\Console\OpsController;
use App\Http\Controllers\Console\PrintsController;
use App\Http\Controllers\Console\SearchController;
use App\Http\Controllers\Console\TeamController;
use App\Http\Controllers\Console\UserController;
use App\Http\Middleware\ConsoleRole;
use App\Http\Middleware\HandleInertiaRequests;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

// Public legal pages linked from the app and the Play Store listing (privacy policy + account deletion URL).
$legal = fn (string $view) => fn () => view("legal.{$view}", [
    'updated' => '22 Dec 2026',
    'contact' => collect([
        config('turantphoto.support_email') ? '<a href="mailto:'.e(config('turantphoto.support_email')).'">'.e(config('turantphoto.support_email')).'</a>' : null,
        config('turantphoto.support_whatsapp') ? '<a href="https://wa.me/'.e(config('turantphoto.support_whatsapp')).'">WhatsApp support</a>' : null,
    ])->filter()->join(' or ') ?: 'support through the app',
]);
Route::get('/privacy', $legal('privacy'))->name('privacy');
Route::get('/delete-account', $legal('delete-account'))->name('delete-account');

/*
| Admin ("Console"): Inertia + React. Old /admin links (Filament, removed) redirect here.
*/
Route::redirect('/admin', '/console');
Route::get('/admin/{any}', fn () => redirect('/console'))->where('any', '.*');

Route::prefix('console')->name('console.')->middleware(HandleInertiaRequests::class)->group(function () {
    Route::middleware('guest:admin')->group(function () {
        Route::get('/login', [AuthController::class, 'show'])->name('login');
        Route::post('/login', [AuthController::class, 'login'])->name('login.post');
    });

    Route::middleware(['auth:admin', ConsoleRole::class])->group(function () {
        Route::post('/logout', [AuthController::class, 'logout'])->name('logout');
        Route::get('/', fn () => redirect()->route(auth('admin')->user()->isSuperAdmin() ? 'console.dashboard' : 'console.users'));
        Route::get('/search', SearchController::class)->name('search');
        Route::get('/users', [UserController::class, 'index'])->name('users');
        Route::get('/users/{user}', [UserController::class, 'show'])->name('users.show');
        Route::post('/users/{user}/quota', [UserController::class, 'quota'])->name('users.quota');
        Route::post('/users/{user}/block', [UserController::class, 'block'])->name('users.block');
        Route::get('/support', [OpsController::class, 'support'])->name('support');
        Route::post('/support/{ticket}', [OpsController::class, 'reply'])->name('support.reply');

        Route::middleware(ConsoleRole::class.':super_admin')->group(function () {
            Route::get('/dashboard', DashboardController::class)->name('dashboard');
            Route::post('/users/{user}/plan', [UserController::class, 'plan'])->name('users.plan');
            Route::get('/users-export', [UserController::class, 'export'])->name('users.export');
            Route::get('/prints', [PrintsController::class, 'index'])->name('prints');
            Route::get('/prints-export', [PrintsController::class, 'export'])->name('prints.export');
            Route::get('/team', [TeamController::class, 'index'])->name('team');
            Route::post('/team', [TeamController::class, 'store'])->name('team.store');
            Route::post('/team/{admin}', [TeamController::class, 'update'])->name('team.update');
            Route::delete('/team/{admin}', [TeamController::class, 'destroy'])->name('team.destroy');
            Route::get('/activity', [TeamController::class, 'activity'])->name('activity');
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
