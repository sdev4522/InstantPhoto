<?php

namespace App\Filament\Resources\Users\Tables;

use App\Models\Subscription;
use App\Models\User;
use App\Services\QuotaService;
use Filament\Actions\Action;
use Filament\Actions\EditAction;
use Filament\Forms\Components\Select;
use Filament\Forms\Components\TextInput;
use Filament\Notifications\Notification;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Filters\SelectFilter;
use Filament\Tables\Table;

class UsersTable
{
    public static function configure(Table $table): Table
    {
        return $table
            ->columns([
                TextColumn::make('id')->sortable(),
                TextColumn::make('mobile')->searchable()->copyable(),
                TextColumn::make('name')->searchable()->placeholder('—'),
                TextColumn::make('shop_name')->searchable()->placeholder('—'),
                TextColumn::make('city')->searchable()->placeholder('—'),
                TextColumn::make('state')->toggleable(isToggledHiddenByDefault: true),
                TextColumn::make('plan')
                    ->label('Plan')
                    ->badge()
                    ->getStateUsing(fn (User $record): string => $record->currentPlan())
                    ->color(fn (string $state): string => match ($state) {
                        'pro' => 'success',
                        'basic' => 'info',
                        default => 'gray',
                    }),
                TextColumn::make('quota_balance')
                    ->label('Quota')
                    ->getStateUsing(fn (User $record): int => $record->quotaBalance())
                    ->numeric(),
                TextColumn::make('status')
                    ->badge()
                    ->color(fn (string $state): string => $state === 'blocked' ? 'danger' : 'success'),
                TextColumn::make('referral_code')->toggleable(isToggledHiddenByDefault: true),
                TextColumn::make('created_at')->dateTime()->sortable()->toggleable(isToggledHiddenByDefault: true),
            ])
            ->filters([
                SelectFilter::make('status')
                    ->options(['active' => 'Active', 'blocked' => 'Blocked']),
                SelectFilter::make('language')
                    ->options(['hi' => 'Hindi', 'en' => 'English']),
            ])
            ->recordActions([
                EditAction::make(),
                Action::make('adjust_quota')
                    ->label('Add/Adjust Quota')
                    ->icon('heroicon-o-plus-circle')
                    ->form([
                        TextInput::make('sheets_delta')
                            ->label('Sheets Delta (+ to add, - to deduct)')
                            ->numeric()
                            ->required()
                            ->default(20),
                        TextInput::make('reference')
                            ->label('Reason / Ticket Ref')
                            ->maxLength(160)
                            ->default('support_adjustment'),
                    ])
                    ->action(function (User $record, array $data): void {
                        app(QuotaService::class)->adjust(
                            $record,
                            'admin_adjustment',
                            (int) $data['sheets_delta'],
                            $data['reference'] ?? 'support_adjustment',
                        );

                        Notification::make()
                            ->title('Quota updated')
                            ->body("New balance: {$record->quotaBalance()} sheets")
                            ->success()
                            ->send();
                    }),
                Action::make('change_plan')
                    ->label('Change Plan')
                    ->icon('heroicon-o-sparkles')
                    ->visible(fn (): bool => auth('admin')->user()?->isSuperAdmin() ?? false)
                    ->form([
                        Select::make('plan')
                            ->options(['free' => 'Free', 'basic' => 'Basic', 'pro' => 'Pro'])
                            ->required(),
                        TextInput::make('months')
                            ->numeric()
                            ->default(1)
                            ->minValue(1)
                            ->maxValue(12),
                    ])
                    ->action(function (User $record, array $data): void {
                        Subscription::query()
                            ->where('user_id', $record->id)
                            ->where('status', 'active')
                            ->update(['status' => 'expired']);

                        if ($data['plan'] !== 'free') {
                            Subscription::query()->create([
                                'user_id' => $record->id,
                                'plan' => $data['plan'],
                                'status' => 'active',
                                'starts_at' => now(),
                                'ends_at' => now()->addMonths((int) ($data['months'] ?? 1)),
                            ]);
                        }

                        Notification::make()
                            ->title("Plan changed to {$data['plan']}")
                            ->success()
                            ->send();
                    }),
                Action::make('toggle_block')
                    ->label(fn (User $record): string => $record->isBlocked() ? 'Unblock' : 'Block')
                    ->color(fn (User $record): string => $record->isBlocked() ? 'success' : 'danger')
                    ->requiresConfirmation()
                    ->action(function (User $record): void {
                        $next = $record->isBlocked() ? 'active' : 'blocked';
                        $record->update(['status' => $next]);

                        Notification::make()
                            ->title("User {$next}")
                            ->success()
                            ->send();
                    }),
            ])
            ->defaultSort('id', 'desc');
    }
}
