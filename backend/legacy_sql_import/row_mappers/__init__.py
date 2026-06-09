"""Concrete row-mapper registry for the legacy SQL import wizard."""

from __future__ import annotations

from .antecedent import AntecedentMapper
from .configuration import ConfigurationMapper
from .consultation import ConsultationMapper
from .courrier import CourrierMapper
from .examen import ExamenMapper
from .medicine import MedicineMapper
from .motif import MotifMapper
from .ordonnance import OrdonnanceMapper
from .patient import PatientMapper
from .rdv import AppointmentMapper, RdvMapper

MAPPERS_BY_CATEGORY = {
    "Patients": [PatientMapper()],
    "Antécédents": [AntecedentMapper()],
    "AntÃ©cÃ©dents": [AntecedentMapper()],
    "Consultations": [ConsultationMapper()],
    "Rendez_Vous": [RdvMapper(), AppointmentMapper()],
    "Médicaments": [MedicineMapper()],
    "MÃ©dicaments": [MedicineMapper()],
    "Motifs_Visite": [MotifMapper()],
    "Ordonnances": [OrdonnanceMapper()],
    "Courriers": [CourrierMapper()],
    "Examens": [ExamenMapper()],
    "Configuration_Cabinet": [ConfigurationMapper()],
}


def get_mappers_for_category(name: str):
    return list(MAPPERS_BY_CATEGORY.get(name, []))


__all__ = ["MAPPERS_BY_CATEGORY", "get_mappers_for_category"]
