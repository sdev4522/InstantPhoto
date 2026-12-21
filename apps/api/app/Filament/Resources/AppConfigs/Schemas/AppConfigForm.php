<?php

namespace App\Filament\Resources\AppConfigs\Schemas;

use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Schemas\Schema;

class AppConfigForm
{
    public static function configure(Schema $schema): Schema
    {
        return $schema
            ->components([
                TextInput::make('key')
                    ->required()
                    ->maxLength(64)
                    ->unique(ignoreRecord: true)
                    ->disabledOn('edit'),
                Textarea::make('value')
                    ->label('Value (JSON)')
                    ->required()
                    ->rows(4)
                    ->formatStateUsing(fn (mixed $state): string => is_string($state) ? $state : json_encode($state, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES))
                    ->dehydrateStateUsing(fn (string $state): mixed => json_decode($state, true) ?? $state),
                TextInput::make('description')
                    ->maxLength(255),
            ]);
    }
}
