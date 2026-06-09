"""Authentication service for user registration and login using PIN-based authentication."""


class RegistrationError(Exception):
    """Raised when registration fails."""
    pass


def validate_registration_input(
    pin: str,
    confirm_pin: str,
    doctor_name: str,
    speciality: str,
    doctor_address: str = "",
    doctor_phone: str = "",
    doctor_email: str = "",
) -> None:
    """Validate registration input. Raises RegistrationError if invalid."""
    if not pin or len(pin) != 4:
        raise RegistrationError("PIN must be exactly 4 digits")
    
    if not pin.isdigit():
        raise RegistrationError("PIN must contain only numbers")
    
    if pin != confirm_pin:
        raise RegistrationError("PINs do not match")
    
    if not doctor_name or len(doctor_name) < 2:
        raise RegistrationError("Doctor name must be at least 2 characters")
    
    if not doctor_address or len(doctor_address.strip()) < 3:
        raise RegistrationError("Doctor address is required")

    if not doctor_phone or len(doctor_phone.strip()) < 6:
        raise RegistrationError("Doctor phone is required")

    if not doctor_email or "@" not in doctor_email or "." not in doctor_email.rsplit("@", 1)[-1]:
        raise RegistrationError("A valid doctor email is required")

    if not speciality:
        raise RegistrationError("Speciality must be selected")