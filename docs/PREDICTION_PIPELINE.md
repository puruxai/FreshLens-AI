# Shelf-life prediction pipeline

`backend/app/modules/shelf_life/pipeline.py` estimates remaining shelf-life days and spoilage risk from seven inputs.

## Inputs

| Parameter | Type | Allowed values / range | Role in model |
| --- | --- | --- | --- |
| `category` | String | `Fruits`, `Vegetables`, `Dairy Products`, `Meat & Poultry`, `Seafood`, `Bakery Products`, `Packaged Foods`, `Beverages` | Selects category ideal temperature, humidity, base days, and sensitivity rates. |
| `packaging_type` | String | `Vacuum Sealed`, `Modified Atmosphere Packaging (MAP)`, `Plastic Wrap`, `Plastic Jug`, `Cartboard Box`, `Cardboard Box`, `Vented`, `None` | Multiplies effective shelf life (`0.9x` to `2.5x`). |
| `temperature` | Float | `-50.0` to `80.0` C | Deviations from category ideal adjust decay rate exponentially. |
| `humidity` | Float | `0.0` to `100.0` % | Absolute deviation from category ideal adjusts decay rate. |
| `air_circulation` | String | `Low`, `Medium`, `High` | Flags ethylene risk on low airflow for produce. |
| `light_exposure` | String | `Dark`, `Low`, `Medium`, `High` | Flags photo-oxidation risk on high light exposure. |
| `storage_duration_days` | Float | `>= 0.0` | Subtracted after scaling starting visual quality. |

A visual score (default `100.0`) and `mold_detected` flag from image analysis are also accepted.

## Processing stages

1. `ShelfLifeFeatureExtractor` validates ranges, builds an 8-element one-hot category vector, applies packaging multipliers, and computes temperature and humidity deviations from category constants.
2. `ShelfLifePredictorModel` returns `0.0` remaining days and `HIGH` risk immediately when `mold_detected` is true. Otherwise it uses empirical decay rates grounded in category constants and reports which environmental factors are accelerating or slowing spoilage.

## Output fields

Predictions return `estimated_remaining_days`, `predicted_expiry_date`, `recommended_temperature`, `recommended_humidity`, `risk_level` (`HIGH` under 2 days, `MEDIUM` 2 to 5 days, `LOW` over 5 days), `confidence_score`, `status` (`SUCCESS`, `INVALID_INPUT`, or `MOLD_CONTAMINATION_OVERRIDE`), `methodology`, `factors_affecting_shelf_life`, and `impact_analysis`.
