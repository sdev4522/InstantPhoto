package expo.modules.turantvision

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.tasks.await
import java.io.File
import java.io.FileOutputStream

class TurantVisionModule : Module() {
  private val ctx get() = appContext.reactContext ?: throw CodedException("NO_CONTEXT", "No React context", null)

  // JS always normalises EXIF rotation via image-manipulator first, so plain decode is upright.
  private fun decode(uri: String): Bitmap {
    val stream = ctx.contentResolver.openInputStream(Uri.parse(uri))
      ?: throw CodedException("OPEN_FAILED", "Cannot open $uri", null)
    return stream.use { BitmapFactory.decodeStream(it) }
      ?: throw CodedException("DECODE_FAILED", "Cannot decode $uri", null)
  }

  override fun definition() = ModuleDefinition {
    Name("TurantVision")

    AsyncFunction("detectFaces") Coroutine { uri: String ->
      val bmp = decode(uri)
      val detector = FaceDetection.getClient(
        FaceDetectorOptions.Builder()
          .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_ACCURATE)
          .setMinFaceSize(0.15f)
          .build()
      )
      try {
        val faces = detector.process(InputImage.fromBitmap(bmp, 0)).await()
          .sortedByDescending { it.boundingBox.width() * it.boundingBox.height() }
          .map {
            val b = it.boundingBox
            mapOf("x" to b.left.toDouble(), "y" to b.top.toDouble(), "w" to b.width().toDouble(), "h" to b.height().toDouble())
          }
        mapOf("width" to bmp.width, "height" to bmp.height, "faces" to faces)
      } finally {
        detector.close()
      }
    }

    AsyncFunction("removeBackground") Coroutine { uri: String ->
      val bmp = decode(uri)
      val segmenter = SubjectSegmentation.getClient(
        SubjectSegmenterOptions.Builder().enableForegroundBitmap().build()
      )
      try {
        val fg = segmenter.process(InputImage.fromBitmap(bmp, 0)).await().foregroundBitmap
          ?: throw CodedException("NO_SUBJECT", "No subject found", null)
        val out = File(ctx.cacheDir, "fg_${System.currentTimeMillis()}.png")
        FileOutputStream(out).use { fg.compress(Bitmap.CompressFormat.PNG, 100, it) }
        Uri.fromFile(out).toString()
      } finally {
        segmenter.close()
      }
    }
  }
}
