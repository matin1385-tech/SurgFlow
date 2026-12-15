"""
Safe Division Utility.
Prevents ZeroDivisionError, NaN, and infinity values in mathematical transformations.
"""

import numpy as np

def safe_divide(numerator, denominator, default=0.0):
    """
    Safely divides numerator by denominator.
    Returns default value if denominator is 0, NaN, or None.
    """
    try:
        if denominator is None or numerator is None:
            return default
        num = float(numerator)
        den = float(denominator)
        if den == 0.0 or np.isnan(den) or np.isinf(den):
            return default
        res = num / den
        if np.isnan(res) or np.isinf(res):
            return default
        return res
    except (ValueError, TypeError, ZeroDivisionError):
        return default
