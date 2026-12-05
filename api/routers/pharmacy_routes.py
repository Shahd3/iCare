from fastapi import APIRouter, HTTPException, Query

from pharmacy.PharmRec import PharmacyLookupError, get_nearby_pharmacies

router = APIRouter(prefix="/pharmacy", tags=["pharmacy"])


@router.get("/nearby")
def nearby_pharmacies(
    lat: float = Query(..., ge=-90, le=90, description="Latitude of user"),
    lon: float = Query(..., ge=-180, le=180, description="Longitude of user"),
    radius: int = Query(3000, ge=100, le=10000, description="Search radius in meters"),
):
    try:
        return {"pharmacies": get_nearby_pharmacies(lat, lon, radius)}
    except PharmacyLookupError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e
