<?php

namespace App\Filament\Resources\Referrals\Tables;

use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Filters\SelectFilter;
use Filament\Tables\Table;

class ReferralsTable
{
    public static function configure(Table $table): Table
    {
        return $table
            ->columns([
                TextColumn::make('id')->sortable(),
                TextColumn::make('referrer.mobile')->label('Referrer')->searchable(),
                TextColumn::make('referee.mobile')->label('Referee')->searchable(),
                TextColumn::make('status')->badge()
                    ->color(fn (string $state): string => match ($state) {
                        'rewarded' => 'success',
                        'first_print' => 'warning',
                        default => 'gray',
                    }),
                TextColumn::make('rewarded_at')->dateTime()->sortable()->placeholder('—'),
                TextColumn::make('created_at')->dateTime()->sortable(),
            ])
            ->filters([
                SelectFilter::make('status')->options([
                    'installed' => 'Installed',
                    'first_print' => 'First Print (capped)',
                    'rewarded' => 'Rewarded',
                ]),
            ])
            ->defaultSort('id', 'desc');
    }
}
