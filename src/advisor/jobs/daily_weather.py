"""Daily job: python -m advisor.jobs.daily_weather"""
from advisor import db
from advisor.sources import openmeteo

if __name__ == "__main__":
    print(openmeteo.refresh(db.connect()))
