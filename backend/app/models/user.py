from sqlalchemy import Boolean, Column, Integer, String, true
from app.db.base import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String, nullable=False, unique=True, index=True)
    password_hash = Column(String, nullable=False)
    role = Column(String, nullable=False, default="read-only")
    is_active = Column(Boolean, nullable=False, server_default=true())

    display_name = Column(String, nullable=True)
    title = Column(String, nullable=True)
