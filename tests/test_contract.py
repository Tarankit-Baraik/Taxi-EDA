import pytest

from taxi import contract


def test_good_file_passes_and_is_profiled(con, write_month):
    row = contract.check_month(con, write_month({}, {"fare_amount": -5.0, "payment_type": 0}), 3)
    assert row["n_rows"] == 2
    assert row["negative_fare_flex"] == 1
    assert row["dropped_by_old_rules"] == 1


def test_missing_column_is_named(con, write_month):
    with pytest.raises(contract.ContractError, match="missing column trip_distance"):
        contract.check_month(con, write_month({}, drop=["trip_distance"]), 3)


def test_wrong_type_is_named(con, write_month):
    with pytest.raises(contract.ContractError, match="fare_amount is VARCHAR"):
        contract.check_month(con, write_month({}, fare_amount="14.0"), 3)


@pytest.mark.parametrize(
    "change, message",
    [
        ({"PULocationID": 900}, "outside 1-265"),
        ({"tpep_pickup_datetime": "2024-03-03 10:00:00"}, "pickups outside 2025-03"),
        ({"trip_distance": None}, "nulls in critical columns"),
    ],
)
def test_bad_values_stop_the_run(con, write_month, change, message):
    with pytest.raises(contract.ContractError, match=message):
        contract.check_month(con, write_month({}, change), 3)
