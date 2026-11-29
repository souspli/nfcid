package com.example.nfcid.nfc.licence

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LicenceProbeTest {
  private val line = "D1NLD11234567890ABCDEFGHIJKLM7"

  @Test
  fun `a line is 30 letters, digits or fillers, spaces ignored`() {
    assertEquals(line, LicenceProbe.cleanLine(" d1nld1 1234567890 abcdefghijklm7 "))
    assertNull(LicenceProbe.cleanLine(line.dropLast(1)))
    assertNull(LicenceProbe.cleanLine(line.dropLast(1) + "-"))
  }

  @Test
  fun `key candidates are cut from the line, the likeliest first`() {
    val c = LicenceProbe.keyCandidates(line).map { it.first to String(it.second, Charsets.US_ASCII) }
    assertEquals("characters 2 to 29" to line.substring(1, 29), c[0])
    assertEquals(listOf(28, 30, 29, 29), c.map { it.second.length })
  }

  @Test
  fun `reads the length of short, long and two-byte-tag objects`() {
    assertEquals(2 + 5, LicenceProbe.tlvLength(byteArrayOf(0x61, 0x05, 0, 0)))
    assertEquals(4 + 0x0123, LicenceProbe.tlvLength(byteArrayOf(0x77, 0x82.toByte(), 0x01, 0x23)))
    assertEquals(3 + 0x81, LicenceProbe.tlvLength(byteArrayOf(0x6F, 0x81.toByte(), 0x81.toByte(), 0)))
    assertEquals(3 + 4, LicenceProbe.tlvLength(byteArrayOf(0x5F, 0x1F, 0x04, 0)))
  }

  @Test
  fun `takes the value out of the outer object`() {
    assertArrayEquals(byteArrayOf(1, 2, 3), LicenceProbe.innerValue(byteArrayOf(0x6F, 0x03, 1, 2, 3)))
  }

  @Test
  fun `the check digit follows the standard's rule and catches a swapped O and 0`() {
    // The worked example of ISO/IEC 18013-3:2009 Amd.1, 8.3.2.5.4.
    assertEquals(true, LicenceProbe.checkDigitMatches("D123T09PJ3Y8478FSD<<<<<<<<<<<1"))
    assertEquals(false, LicenceProbe.checkDigitMatches("D123TO9PJ3Y8478FSD<<<<<<<<<<<1"))
    // ...and its input string: characters 2 to 29.
    assertEquals("123T09PJ3Y8478FSD<<<<<<<<<<<", String(LicenceProbe.keyCandidates("D123T09PJ3Y8478FSD<<<<<<<<<<<1")[0].second, Charsets.US_ASCII))
  }
}
