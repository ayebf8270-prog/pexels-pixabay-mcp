from fastapi import FastAPI
from pydantic import BaseModel, Field
from analytics_engine import predict_dixon_coles_matrix

app = FastAPI(title="Football Intelligence Analytics API", version="1.2.0")


class PredictRequest(BaseModel):
    lambda_home: float = Field(..., gt=0.05, lt=8.0)
    lambda_away: float = Field(..., gt=0.05, lt=8.0)
    rho: float = Field(-0.11, ge=-0.35, le=0.35)


@app.get("/health")
def health():
    return {"status": "ok", "engine": "dixon-coles-scipy"}


@app.post("/predict")
def predict(req: PredictRequest):
    return predict_dixon_coles_matrix(req.lambda_home, req.lambda_away, req.rho)
