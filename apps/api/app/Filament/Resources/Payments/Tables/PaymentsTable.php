<?php

namespace App\Filament\Resources\Payments\Tables;

use App\Models\Payment;
use Filament\Actions\Action;
use Filament\Notifications\Notification;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Filters\SelectFilter;
use Filament\Tables\Table;

class PaymentsTable
{
    public static function configure(Table $table): Table
    {
        return $table
            ->columns([
                TextColumn::make('id')->sortable(),
                TextColumn::make('invoice_no')->searchable()->placeholder('—'),
                TextColumn::make('user.mobile')->label('Mobile')->searchable(),
                TextColumn::make('plan')->badge()->placeholder('—'),
                TextColumn::make('amount')->money('INR')->sortable(),
                TextColumn::make('method')->badge(),
                TextColumn::make('gateway_payment_id')->searchable()->toggleable(isToggledHiddenByDefault: true),
                TextColumn::make('status')->badge()
                    ->color(fn (string $state): string => match ($state) {
                        'paid' => 'success',
                        'failed' => 'danger',
                        'refunded' => 'warning',
                        default => 'gray',
                    }),
                TextColumn::make('created_at')->dateTime()->sortable(),
            ])
            ->filters([
                SelectFilter::make('status')
                    ->options([
                        'pending' => 'Pending',
                        'paid' => 'Paid',
                        'failed' => 'Failed',
                        'refunded' => 'Refunded',
                    ]),
                SelectFilter::make('method')
                    ->options([
                        'razorpay' => 'Razorpay',
                        'play_store' => 'Play Store',
                    ]),
            ])
            ->recordActions([
                Action::make('mark_refunded')
                    ->label('Mark Refunded')
                    ->color('warning')
                    ->requiresConfirmation()
                    ->visible(fn (Payment $record): bool => $record->status === 'paid')
                    ->action(function (Payment $record): void {
                        $record->update(['status' => 'refunded']);

                        Notification::make()
                            ->title('Payment marked refunded')
                            ->success()
                            ->send();
                    }),
            ])
            ->defaultSort('id', 'desc');
    }
}
