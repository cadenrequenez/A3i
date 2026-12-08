from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
import logging
from app import crud, models, schemas
from app.core.deps import get_db, get_current_user, get_current_admin, oauth2_scheme
from app.core.security import create_access_token, verify_password
from app.core import token_blacklist

router = APIRouter(prefix="/auth", tags=["auth"])
logger = logging.getLogger(__name__)


@router.post("/login", response_model=schemas.Token)
def login(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    user = db.query(models.User).filter(models.User.username == form_data.username).first()
    if not user or not user.is_active or not verify_password(form_data.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    token = create_access_token(subject=user.username, role=user.role)
    return schemas.Token(access_token=token)


@router.post("/users", response_model=schemas.UserOut)
def create_user(
    data: schemas.UserCreate,
    db: Session = Depends(get_db),
    _admin: models.User = Depends(get_current_admin),
):
    existing = db.query(models.User).filter(models.User.username == data.username).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="User already exists")
    try:
        return crud.create_user(db, data)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User already exists",
        ) from exc
    except Exception as exc:
        db.rollback()
        logger.exception("Unexpected error while creating user")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create user",
        ) from exc


@router.post("/logout")
def logout(token: str = Depends(oauth2_scheme), _user=Depends(get_current_user)):
    token_blacklist.add(token)
    return {"status": "logged_out"}


@router.get("/me", response_model=schemas.UserOut)
def current_profile(user=Depends(get_current_user)):
    return user
